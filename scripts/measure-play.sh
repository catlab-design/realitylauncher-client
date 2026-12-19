#!/usr/bin/env bash
# Samples memory and CPU of the launcher, its WebKit processes and the game once
# a second from /proc (Linux, read-only), writes a CSV and prints medians.
# PSS splits shared memory fairly between processes; 100 % CPU is one core.
set -euo pipefail
export LC_ALL=C

usage() {
    echo "usage: measure-play.sh --label NAME [--seconds 60] [--pid PID] [--out DIR]"
}
die() {
    echo "measure-play: $*" >&2
    exit 1
}

label="" seconds=60 root="" out="."
while (($#)); do
    case "$1" in
        -h | --help) usage; exit 0 ;;
        --label | --seconds | --pid | --out)
            (($# >= 2)) || die "$1 needs a value"
            case "$1" in
                --label) label=$2 ;;
                --seconds) seconds=$2 ;;
                --pid) root=$2 ;;
                --out) out=$2 ;;
            esac
            shift 2
            ;;
        *) usage >&2; die "unknown option: $1" ;;
    esac
done
[[ $label =~ ^[A-Za-z0-9._-]+$ ]] || die "--label is required (letters, digits, . _ -)"
[[ $seconds =~ ^[1-9][0-9]*$ ]] || die "--seconds must be a positive whole number"
[[ -r /proc/self/smaps_rollup ]] || die "needs Linux with /proc/<pid>/smaps_rollup"

if [[ -z $root ]]; then
    found=()
    for comm in /proc/[0-9]*/comm; do
        # Built from source, or installed (the kernel cuts names to 15 characters).
        case "$(cat "$comm" 2>/dev/null || true)" in
            ml-tauri-poc | reality-launche*)
                pid=${comm#/proc/}
                found+=("${pid%/comm}")
                ;;
        esac
    done
    ((${#found[@]} > 0)) || die "the launcher is not running; open it and start the game first, or use --pid"
    ((${#found[@]} == 1)) || die "expected one running launcher, found ${#found[@]}${found[*]:+ (PIDs ${found[*]})}; use --pid"
    root=${found[0]}
fi
[[ $root =~ ^[0-9]+$ && -d /proc/$root ]] || die "no process with PID $root"

mkdir -p "$out"
csv="$out/$label-$(date +%Y%m%d-%H%M%S).csv"
echo "second,group,processes,pss_kb,cpu_percent" >"$csv"
hz=$(getconf CLK_TCK)
declare -A previous=()
warned=0

# Prints "pid group cpu_ticks" for the root and all its descendants.
process_tree() {
    { cat /proc/[0-9]*/stat 2>/dev/null || true; } | awk -v root="$root" '
        {
            open = index($0, "("); close_at = 0
            for (i = length($0); i > 0; i--) if (substr($0, i, 1) == ")") { close_at = i; break }
            pid = $1; comm[pid] = substr($0, open + 1, close_at - open - 1)
            split(substr($0, close_at + 2), f, " ")
            parent[pid] = f[2]; ticks[pid] = f[12] + f[13]
        }
        END {
            for (pid in parent) {
                at = pid; hops = 0
                while (at != root && (at in parent) && hops++ < 64) at = parent[at]
                if (at != root || !(root in parent)) continue
                if (pid == root) group = "launcher"
                else if (comm[pid] ~ /^WebKit/) group = "webkit"
                else if (comm[pid] == "java") group = "game"
                else group = "other"
                print pid, group, ticks[pid]
            }
        }'
}

now() { awk '{ print $1 }' /proc/uptime; }

start=$(now)
last=$start
while read -r pid _ ticks; do previous[$pid]=$ticks; done < <(process_tree)

ended=0
for ((second = 1; second <= seconds; second++)); do
    sleep "$(awk -v start="$start" -v n="$second" -v now="$(now)" 'BEGIN { d = start + n - now; print (d > 0 ? d : 0) }')"
    at=$(now)
    rows=""
    while read -r pid group ticks; do
        pss=$(awk '/^Pss:/ { print $2; exit }' "/proc/$pid/smaps_rollup" 2>/dev/null || true)
        if [[ -z $pss ]]; then
            if ((!warned)) && [[ -d /proc/$pid ]]; then
                echo "measure-play: cannot read the memory of PID $pid; its PSS is left out" >&2
                warned=1
            fi
            [[ -d /proc/$pid ]] || continue
            pss=0
        fi
        rows+="$group $pss $((ticks - ${previous[$pid]:-$ticks}))"$'\n'
        previous[$pid]=$ticks
    done < <(process_tree)
    if [[ -z $rows ]]; then
        ended=1
        break
    fi
    awk -v second="$second" -v hz="$hz" -v elapsed="$(awk -v a="$last" -v b="$at" 'BEGIN { print b - a }')" '
        NF == 3 { n[$1]++; pss[$1] += $2; ticks[$1] += $3 }
        END {
            for (g in n) printf "%d,%s,%d,%d,%.1f\n", second, g, n[g], pss[g], (elapsed > 0 ? ticks[g] / hz / elapsed * 100 : 0)
        }' <<<"$rows" | sort >>"$csv"
    last=$at
done

echo "$csv"
printf '%-10s %14s %12s\n' group "PSS (MB)" "CPU (%)"
for group in launcher webkit game other; do
    median() {
        awk -F, -v g="$group" -v col="$1" '$2 == g { print $col }' "$csv" | sort -n |
            awk '{ v[NR] = $1 } END { if (NR) print (NR % 2 ? v[(NR + 1) / 2] : (v[NR / 2] + v[NR / 2 + 1]) / 2) }'
    }
    pss=$(median 4)
    [[ -n $pss ]] || continue
    printf '%-10s %14.1f %12.1f\n' "$group" "$(awk -v kb="$pss" 'BEGIN { print kb / 1024 }')" "$(median 5)"
done
((ended == 0)) || die "PID $root ended early; the results cover only part of the run"

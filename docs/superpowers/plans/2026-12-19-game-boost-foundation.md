# Game Boost Round 1: Foundation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every game start and stop handled correctly, drop wasted log work, give correct RAM advice, and provide a repeatable performance baseline.

**Architecture:** Run identity, cleanup decisions, output draining and the bounded startup work live in a new, testable module, `game_run.rs`; `launcher.rs` wires them to Tauri, presence, hotswap, telemetry and Discord. RAM advice becomes a pure TypeScript module. The baseline is a standalone read-only script.

**Tech Stack:** Rust, Tauri v2, tokio, React 19, TypeScript, `bun:test`, Bash and awk.

**Spec:** `docs/superpowers/specs/2026-12-19-game-boost-foundation-design.md`

## Global Constraints

- Remove no animation, effect or feature. Animations keep playing while the launcher window is visible, including during a game.
- Saved RAM values are never rewritten. The 4096 MB default stays.
- Player Stop is not a crash: it never writes a hotswap crash lock.
- Discord, telemetry and presence never fail or delay a launch. Each startup step is limited to 10 s.
- Lock order is `GAME_PROCESS`, then `LAUNCHING`. Never hold a lock across `.await`.
- Never put tokens in log messages.
- Add no dependencies. Comments and commits are in English.
- `src-tauri/src/mod_meta.rs`, `reports/` and `research_notes/` hold unrelated uncommitted work: never stage, edit or revert them. Stage files by name.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Stop, then Play on the same instance within 500 ms: the old run's cleanup must not unregister, delete or reset anything of the new run (Tasks 2 and 3).
2. The API or Discord hangs after the spawn: output is still read, and `game_launch` is still queued (Task 2).
3. The game prints bytes that are not UTF-8: later lines are still read (Task 2).
4. The RAM commands return 0 or fail: advice and the slider stay usable (Task 1).
5. The saved RAM is above the new limit on a 4 GB PC: opening settings must not change it (Task 1, manual check).

## File Map

| File | Responsibility |
|---|---|
| `src/lib/ramAdvice.ts` + test (new) | RAM advice table |
| `src-tauri/src/game_run.rs` (new) | Run slot, poll decision, cleanup plan, line draining, bounded startup |
| `src-tauri/src/launcher.rs` | Wiring and event order |
| `src-tauri/src/hotswap_watch.rs` | Unregister only the watch's own session |
| `src-tauri/src/config.rs` | RAM limit |
| `scripts/measure-play.sh` (new) | Baseline sampling |

---

### Task 1: RAM advice and limit

**Files:**
- Create: `src/lib/ramAdvice.ts`, `src/lib/ramAdvice.test.ts`
- Modify: `src-tauri/src/config.rs:521-529`, `src/components/tabs/settingsTabs/RamSlider.tsx:24-33`, `src/components/tabs/settingsTabs/GameTab.tsx:8`, `src/components/tabs/ModPackTabs/InstanceSettingsModal.tsx:12,60-70,167-168,671`

**Interfaces:**
- Produces: `recommendedRamFor(systemRamMB: number, capMB: number): number`; Rust `fn max_ram_for(system_mb: u64) -> u64`

- [ ] **Step 1: Write the failing TypeScript test**

```ts
import { describe, expect, test } from "bun:test";
import { recommendedRamFor } from "./ramAdvice";

describe("recommendedRamFor", () => {
    test("follows the advice table", () => {
        for (const [system, advice] of [
            [2000, 2048], [3900, 2048], [5900, 3852], [6999, 4096], [7751, 4096], [8000, 4096],
            [11800, 6144], [15800, 8192], [31800, 16384],
        ]) {
            expect(recommendedRamFor(system, 65536)).toBe(advice);
        }
    });

    test("never falls as system RAM rises, and respects the cap", () => {
        let previous = 0;
        for (let mb = 2000; mb <= 64000; mb += 50) {
            const advice = recommendedRamFor(mb, 65536);
            expect(advice).toBeGreaterThanOrEqual(previous);
            expect(recommendedRamFor(mb, 3000)).toBeLessThanOrEqual(3000);
            previous = advice;
        }
    });

    test("unknown system RAM or cap falls back to 4096", () => {
        expect(recommendedRamFor(0, 8192)).toBe(4096);
        expect(recommendedRamFor(8000, 0)).toBe(4096);
    });
});
```

- [ ] **Step 2: Run it.** `bun test src/lib/ramAdvice.test.ts` → FAIL, module not found.
- [ ] **Step 3: Implement `recommendedRamFor` in `src/lib/ramAdvice.ts`** with the table in spec §4. `systemRamMB <= 0` gives 4096 before the cap; `capMB <= 0` means no cap.
- [ ] **Step 4: Write the failing Rust test** in the `config.rs` tests module:

```rust
#[test]
fn max_ram_leaves_room_for_the_system() {
    assert_eq!(max_ram_for(2000), 2048);
    assert_eq!(max_ram_for(3900), 2048);
    assert_eq!(max_ram_for(7751), 5703);
    assert_eq!(max_ram_for(15800), 13752);
}
```

- [ ] **Step 5: Run it.** `cargo test --manifest-path src-tauri/Cargo.toml --lib max_ram_leaves` → FAIL, `max_ram_for` not found.
- [ ] **Step 6: Implement `fn max_ram_for(system_mb: u64) -> u64`** as a saturating subtraction of 2048 with a floor of 2048, and have `get_max_ram` return `max_ram_for(get_system_ram())`.
- [ ] **Step 7: Use it in the UI.**
  - Delete `recommendedRamFor` from `RamSlider.tsx`. Import it from `lib/ramAdvice` in `GameTab.tsx` and `InstanceSettingsModal.tsx`.
  - In `InstanceSettingsModal`, set `maxRamMB` from `getMaxRam()` and a new `systemRamMB` state from `getSystemRam()`, both starting at the cached values exported by `src/api.ts`. `ramCapMB` stays `maxRamMB || 8192`; advice becomes `recommendedRamFor(systemRamMB, ramCapMB)`; `ram_description` shows `systemRamMB`.
  - Opening either screen must not call `onUpdate` or `setConfig`.
- [ ] **Step 8: Run** `bun test`, `bun run check:bridge` and the Step 5 command → all PASS.
- [ ] **Step 9: Commit** the six files: `fix(ram): correct RAM advice and limits`.

---

### Task 2: `game_run` module

**Files:**
- Create: `src-tauri/src/game_run.rs` (tests inside)
- Modify: `src-tauri/src/lib.rs` (add `pub mod game_run;`)

**Interfaces:**
- Produces:

```rust
pub trait GameChild {
    /// Ok(None) = running; Ok(Some(code)) = exited, code None when killed by a signal.
    fn poll_exit(&mut self) -> std::io::Result<Option<Option<i32>>>;
}
impl GameChild for std::process::Child { /* try_wait */ }

pub struct RunningGame<C = std::process::Child> { pub run: u64, pub child: C }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunEnd { Exited(Option<i32>), StoppedByPlayer }

/// None while `run` is still running. Empties the slot when its own game has exited.
pub fn poll_run<C: GameChild>(slot: &mut Option<RunningGame<C>>, run: u64) -> Option<RunEnd>;

#[derive(Debug, PartialEq, Eq)]
pub struct CleanupPlan { pub update_crash_lock: bool, pub emit_stopped: bool }
impl RunEnd {
    pub fn cleanup(self) -> CleanupPlan;
    pub fn log_line(self) -> (&'static str, String); // (level, message)
}

/// True when no launch or game owns the launcher, so shared state may be reset.
pub fn may_reset_shared(playing: Option<&str>) -> bool;

/// Calls `on_line` for each line until EOF or a read error. Invalid UTF-8 is replaced.
pub fn drain_lines(reader: impl std::io::BufRead, on_line: impl FnMut(&str));

pub const STARTUP_LIMIT: std::time::Duration = std::time::Duration::from_secs(10);

/// Runs both steps at once, each limited to `limit`; `queue_launch` always runs
/// as soon as the user-id step ends or times out.
pub async fn run_startup(
    limit: std::time::Duration,
    discord: impl std::future::Future<Output = ()>,
    user_id: impl std::future::Future<Output = ()>,
    queue_launch: impl FnOnce(),
);
```

- [ ] **Step 1: Write the failing tests**

```rust
struct Fake(std::io::Result<Option<Option<i32>>>);
impl GameChild for Fake {
    fn poll_exit(&mut self) -> std::io::Result<Option<Option<i32>>> {
        match &self.0 { Ok(v) => Ok(*v), Err(_) => Err(std::io::Error::other("gone")) }
    }
}
fn slot(run: u64, child: Fake) -> Option<RunningGame<Fake>> { Some(RunningGame { run, child }) }

#[test]
fn own_running_game_keeps_its_slot() {
    let mut s = slot(1, Fake(Ok(None)));
    assert_eq!(poll_run(&mut s, 1), None);
    assert!(s.is_some());
}

#[test]
fn own_exit_empties_the_slot() {
    let mut s = slot(1, Fake(Ok(Some(Some(3)))));
    assert_eq!(poll_run(&mut s, 1), Some(RunEnd::Exited(Some(3))));
    assert!(s.is_none());
    let mut broken = slot(1, Fake(Err(std::io::Error::other("gone"))));
    assert_eq!(poll_run(&mut broken, 1), Some(RunEnd::Exited(None)));
    assert!(broken.is_none());
}

#[test]
fn empty_or_newer_slot_means_the_player_stopped_this_run() {
    let mut empty: Option<RunningGame<Fake>> = None;
    assert_eq!(poll_run(&mut empty, 1), Some(RunEnd::StoppedByPlayer));
    let mut newer = slot(2, Fake(Ok(Some(Some(0)))));
    assert_eq!(poll_run(&mut newer, 1), Some(RunEnd::StoppedByPlayer));
    assert!(newer.is_some(), "a newer game must not be reaped");
}

#[test]
fn cleanup_depends_on_how_the_run_ended() {
    assert_eq!(RunEnd::Exited(Some(1)).cleanup(), CleanupPlan { update_crash_lock: true, emit_stopped: true });
    assert_eq!(RunEnd::StoppedByPlayer.cleanup(), CleanupPlan { update_crash_lock: false, emit_stopped: false });
    assert_eq!(RunEnd::StoppedByPlayer.log_line(), ("INFO", "Minecraft was stopped by the player".to_string()));
    assert_eq!(RunEnd::Exited(Some(0)).log_line(), ("INFO", "Minecraft closed normally (exit code 0)".to_string()));
    assert_eq!(RunEnd::Exited(Some(1)).log_line().0, "ERROR");
    assert_eq!(RunEnd::Exited(None).log_line(), ("WARN", "Minecraft was stopped".to_string()));
}

#[test]
fn shared_state_is_kept_for_a_newer_launch() {
    assert!(may_reset_shared(None));
    assert!(!may_reset_shared(Some("pack")));
}

#[test]
fn draining_survives_invalid_utf8() {
    let mut lines = Vec::new();
    drain_lines(&b"one\r\n\xff\xfe\nlast"[..], |l| lines.push(l.to_string()));
    assert_eq!(lines, ["one", "\u{fffd}\u{fffd}", "last"]);
}

#[tokio::test]
async fn hung_startup_steps_are_bounded_and_still_queue_the_launch() {
    let queued = std::cell::Cell::new(false);
    let work = run_startup(
        std::time::Duration::from_millis(20),
        std::future::pending(),
        std::future::pending(),
        || queued.set(true),
    );
    tokio::time::timeout(std::time::Duration::from_secs(5), work).await.expect("bounded");
    assert!(queued.get());
}
```

- [ ] **Step 2: Run them.** `cargo test --manifest-path src-tauri/Cargo.toml --lib game_run` → FAIL to compile, names not found.
- [ ] **Step 3: Implement the interface above.** `Exited` messages for a non-zero code are copied unchanged from `launcher.rs:947-954`. `drain_lines` uses `read_until(b'\n')`, strips a trailing `\n` or `\r\n`, and uses `from_utf8_lossy`. `run_startup` uses `tokio::join!` and `tokio::time::timeout`.
- [ ] **Step 4: Run Step 2's command** → 7 passed.
- [ ] **Step 5: Commit** both files: `feat(launcher): add testable game run lifecycle`.

---

### Task 3: Wire the lifecycle into the launcher

**Files:**
- Modify: `src-tauri/src/launcher.rs` (lines 14, 49-67, 136-177, 767-1004), `src-tauri/src/hotswap_watch.rs` (session registry, `spawn_hotswap_watch`, `WatchHandle`), `docs/CHANGELOG.md`, `CLAUDE.md`

**Interfaces:**
- Consumes: everything Task 2 produces
- Produces: `static GAME_PROCESS: Lazy<Mutex<Option<RunningGame>>>`; `fn unregister_session(instance_id: &str, session_dir: &Path)`

- [ ] **Step 1: Write the failing registry test** in `hotswap_watch.rs`, reading the private `SESSIONS` map directly because there is no lookup helper: register `/a` for instance `"relaunch-test"`, register `/b` for the same instance, call `unregister_session("relaunch-test", Path::new("/a"))`, and assert the map still holds `/b`. Then unregister `/b` and assert the entry is gone. Update the existing `reg-inst` test to the new signature.
- [ ] **Step 2: Run it.** `cargo test --manifest-path src-tauri/Cargo.toml --lib hotswap_watch` → FAIL to compile, wrong argument count.
- [ ] **Step 3: Implement.** `unregister_session` removes the entry only when its directory equals `session_dir`. `WatchHandle` stores its `session_dir` and passes it in `stop`. Run Step 2's command → PASS.
- [ ] **Step 4: Change the slot.** `GAME_PROCESS` holds `RunningGame { run: launch_gen, child }`. Adapt `kill_game`; its events, locking and process handling stay the same. `cancel_launch` needs no change.
- [ ] **Step 5: Reorder `launch_game` after the spawn:**
  1. In the registration block, after storing the game and setting `LAUNCHING` to false, emit `game-started` while the `GAME_PROCESS` guard is still held. Remove the later emit.
  2. Start the stdout and stderr threads immediately after that block, through `drain_lines`. Stdout lines are discarded. Stderr keeps `println!` and the early copy to `launcher.log`.
  3. Keep `mark_played`, `mark_stage` and the "Minecraft started" line, and emit the `running` progress here.
  4. `tokio::spawn` the startup task: `run_startup(STARTUP_LIMIT, …)` with the existing Discord "playing" call, `ensure_user_id_resolved()`, and a closure that queues the existing `game_launch` payload and calls `flush_now()`. Keep its `JoinHandle`.
  5. Start presence, the hotswap watch and the monitor as today.
- [ ] **Step 6: Replace the monitor body.** Every 500 ms, call `poll_run` under the lock and release the lock. When it returns an end, run this once and exit the loop:
  1. `launch_log::append` with `log_line()`. Skip it if `!may_reset_shared(…)` for a `StoppedByPlayer` end, because a relaunch may already have recreated the log.
  2. Stop presence and the hotswap watch.
  3. If `update_crash_lock`, update the lock and send its telemetry as today.
  4. If `emit_stopped`, emit `game-stopped` and then clear `PLAYING_INSTANCE_ID`.
  5. Prune hotswap sessions only if `may_reset_shared(…)`. A new run may already own a session directory, and its own cleanup prunes later.
  6. Await the startup handle, ignoring a `JoinError`.
  7. Queue and flush `game_close`.
  8. If `may_reset_shared(…)`, set Discord to idle.

  `may_reset_shared` reads `PLAYING_INSTANCE_ID` afresh each time.
- [ ] **Step 7: Delete** `LogPayload`, `classify_log_level` and both `game-log` emits. `rg 'game-log|LogPayload|classify_log_level' src src-tauri/src` → no output.
- [ ] **Step 8: Update the docs.**
  - `docs/CHANGELOG.md`, new `## [Unreleased] — 2026-12-19`. Fixed: Stop cleanup, output reading waiting on the network, `game-started` after `game-stopped`, RAM advice and limit. Perf: unused per-line log events removed.
  - `CLAUDE.md`: add `game_run.rs` and `lib/ramAdvice.ts` to the structure, add a gotcha on run identity, event order and cleanup rules, and state at lines 148 and 387 that no code uses `src-tauri/config/`.
- [ ] **Step 9: Run every check:** `cargo check --manifest-path src-tauri/Cargo.toml --lib`, `cargo test --manifest-path src-tauri/Cargo.toml --lib`, `bun test`, `bun run check:bridge` → all PASS with no new warnings.
- [ ] **Step 10: Commit** the four files: `fix(launcher): run full cleanup when a game is stopped`.

---

### Task 4: Baseline script

**Files:**
- Create: `scripts/measure-play.sh` (executable)
- Modify: `CLAUDE.md` (structure and §7 commands), `docs/CHANGELOG.md`

**Interfaces:**
- Produces: `scripts/measure-play.sh --label NAME [--seconds 60] [--pid PID] [--out DIR]`

- [ ] **Step 1: Implement the script** with Bash, awk and `/proc` only.
  - Without `--pid`, it uses the one process whose `comm` is `ml-tauri-poc`; with none or several it exits 1 and lists what it found.
  - It walks child processes each second and groups them: `launcher` is the root PID, `webkit` is any descendant whose `comm` starts with `WebKit`, `game` is any descendant named `java`, and `other` is the rest.
  - The CSV `DIR/<label>-<timestamp>.csv` (default `DIR` is the current directory) has the header `second,group,processes,pss_kb,cpu_percent`. PSS comes from `smaps_rollup`; CPU is the change in `utime+stime` per elapsed second, where 100 means one core.
  - A process that disappears during a sample is skipped. An unreadable `smaps_rollup` prints one warning to stderr.
  - At the end it prints the median PSS and CPU of each group.
- [ ] **Step 2: Check it.**
  - `bash -n scripts/measure-play.sh` → no output.
  - `scripts/measure-play.sh --label self --seconds 3 --pid $$ --out <scratch dir>` → exit 0, a `launcher` row for each of 3 seconds with `pss_kb` above 0, and a median table.
  - `scripts/measure-play.sh --label none --pid 999999999` → exit 1 with a clear message.
- [ ] **Step 3: Document it** in `CLAUDE.md` and the changelog, then **commit** the three files: `feat(scripts): add play-time resource sampler`.

---

### Task 5: Check in the real app and record the baseline

Needs the maintainer, who starts the launcher and the game. Nothing else heavy may run while measuring.

**Files:**
- Create: `docs/superpowers/specs/2026-12-19-game-boost-foundation-results.md`

- [ ] **Step 1: Manual checks**, each recorded as pass or fail:
  - Stop a running game: Discord returns to the launcher page, the tab badge disappears for other players, and `launcher.log` ends with "Minecraft was stopped by the player".
  - Close the game normally, then kill its Java process from outside: the UI and log behave as before.
  - Stop, then Play at once: the new game keeps its Discord status and Stop button, and its log has no closing line from the old run.
  - Live Log shows launcher and game lines.
  - With saved RAM above the limit, open and close Settings > Game and the instance settings: the saved value is unchanged.
- [ ] **Step 2: Measure a release build.** Same instance, world and route; three 60 s runs with the launcher visible and three minimised. Record the script medians, Play-to-spawn time from `launcher.log`, and FPS and 1% low from MangoHud or a similar tool.
- [ ] **Step 3: Write the results file** with machine, versions, method, every run, medians, and anything not measured. Draw no FPS conclusion from differences smaller than the spread between runs.
- [ ] **Step 4: Commit** it: `docs: record game boost baseline`.

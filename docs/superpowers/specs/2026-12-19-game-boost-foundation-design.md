# Game Boost Round 1: Foundation — Design

**Date:** 2026-12-19
**Status:** Approved in brainstorming, awaiting spec review
**Repo touched:** `realitylauncher-client`

## 1. Goal

Make Minecraft run as fast as the launcher can help it run, and keep the launcher light, **without removing any animation, effect or feature**. The work is split into four rounds, each with its own spec:

1. **Foundation (this spec):** correct game start/stop handling, less wasted work, correct RAM advice, a measured baseline.
2. **Light launcher:** pause webview work when minimised on Windows, make `closeOnLaunch` work, hold update downloads during play.
3. **Game Boost:** discrete GPU selection on Windows, Mojang's `default-user-jvm` flags for 26.x.
4. **Boost FPS:** an opt-in, removable performance-mod set.

Decision for every round: while the launcher window is visible, its animations keep playing, including during a game. They may pause only when the window is minimised or hidden.

### Success criteria

- Every way a game can end runs the same cleanup exactly once.
- `game-started` is never emitted after `game-stopped` for the same run.
- Reading game output never waits for a network or Discord call.
- RAM advice never falls as system RAM rises, and both settings screens give the same advice.
- A repeatable baseline exists for rounds 2–4. This round promises no FPS gain.

### Out of scope

Minimise/WebView2 changes, `closeOnLaunch`, GPU selection, JVM flags, performance mods, loader-profile caching, the 4096 MB default, and the order of steps before the game is spawned.

## 2. Problems today

Found by reading the code; none has been reproduced yet.

- `kill_game` clears `GAME_PROCESS` itself, so the monitor takes its `NotSpawning` branch and exits. Stopping presence, stopping the hotswap watch, sending `game_close` and setting Discord to idle happen only in the `Stopped` branch, so they are skipped after Stop.
- After the spawn, `launch_game` awaits Discord and `ensure_user_id_resolved` (a request with no total timeout) before it reads stdout/stderr. A full pipe could stall the game.
- Stop pressed in that window emits `game-stopped`, then `launch_game` continues and emits `game-started`.
- Each output line is classified and emitted as `game-log`, which nothing in `src/` listens to.
- `recommendedRamFor` uses round thresholds, but PCs report less than their nominal RAM. 7,751 MB is advised 5,703 MB, while 8,000 MB is advised 4,096 MB.
- `InstanceSettingsModal` uses total system RAM as the slider limit and passes it as both arguments of `recommendedRamFor`. `GameTab` uses `get_max_ram` for the limit, so the two screens can disagree.

## 3. Game lifecycle (`src-tauri/src/launcher.rs`)

### Run identity

`GAME_PROCESS` holds the child together with its run id, the existing `launch_gen`. The monitor acts only on its own run:

| What the monitor finds | Meaning | Action |
|---|---|---|
| Its run, still alive | Running | Keep polling every 500 ms |
| Its run, exited or unreadable | Game ended | Clear the slot, then clean up as **Exited** |
| Empty slot, or another run | The player pressed Stop | Clean up as **Stopped by player** |

The decision is a small function that takes the slot and a run id, so it can be tested without a game.

### Order after spawn

1. Register the child under the `GAME_PROCESS` lock, with the existing cancellation check. Emit `game-started` **before releasing that lock**. `kill_game` emits `game-stopped` under the same lock, so the order is guaranteed.
2. Start the stdout and stderr reader threads.
3. Start the **startup task** in the background: the Discord "playing" update, and user-id resolution followed by the `game_launch` event. The two run concurrently, each limited to 10 s. `game_launch` is queued even if user-id resolution times out.
4. Start presence and the hotswap watch, then the monitor.

The startup task and the monitor do not delay `launch_game` returning.

### Cleanup

One function serves both endings, in this order:

| Step | Exited | Stopped by player |
|---|---|---|
| Append the closing line to `launcher.log` | Exit-code message, as today | "Minecraft was stopped by the player" |
| Stop presence and the hotswap watch | Yes | Yes |
| Update the hotswap crash lock | Yes | **No**: Stop is not a crash |
| Prune old hotswap sessions | Yes | Yes |
| Emit `game-stopped`, clear `PLAYING_INSTANCE_ID` | Yes | No: `kill_game` already did both |
| Wait for the startup task (at most 10 s) | Yes | Yes |
| Queue and flush `game_close` | Yes | Yes |
| Set Discord to idle | If no newer launch is active | If no newer launch is active |

- The UI learns that the game ended before any waiting starts.
- Waiting for the startup task keeps `game_launch` before `game_close`, and "playing" before "idle".
- A newer launch is active when `PLAYING_INSTANCE_ID` is set. The check runs immediately before the Discord call, so a Stop followed by a quick relaunch keeps the new game's status.

### Game output

Remove the `game-log` emits, `LogPayload` and `classify_log_level`. Both threads keep reading until the pipe closes, decoding invalid UTF-8 lossily so that a bad byte cannot drop a line. The stderr thread keeps printing to the console and copying early lines to `launcher.log`. Live Log reads files and is unaffected.

## 4. RAM advice

**`recommendedRamFor(systemRamMB, capMB)`** moves to `src/lib/ramAdvice.ts`, so it can be tested without React:

| Reported system RAM | Advice |
|---|---|
| ≥ 30,000 MB | 16,384 MB |
| ≥ 15,000 MB | 8,192 MB |
| ≥ 11,000 MB | 6,144 MB |
| ≥ 7,000 MB | 4,096 MB |
| below 7,000 MB | system RAM − 2,048, kept between 2,048 and 4,096 MB |

The result is still capped at `capMB`. The thresholds leave room for memory reserved by firmware and integrated graphics; they are a judgement, not a measurement.

**`get_max_ram`** returns system RAM − 2,048, but never less than 2,048. A 4 GB PC therefore gets a 2,048 MB limit instead of 4,096.

**`InstanceSettingsModal`** uses `getMaxRam()` for the slider limit and `getSystemRam()` for the advice and description, like `GameTab`.

Saved values are never rewritten, even above the new limit. The launch still uses the saved value, and the slider shows it at its maximum position until the player changes it.

## 5. Baseline

`scripts/measure-play.sh` (Linux, read-only) samples `/proc` once a second for a given duration and label. For the launcher, its WebKit processes and the game, it writes a CSV of PSS memory and CPU time, then prints medians.

It finds WebKit processes as children of the launcher PID, so other WebKit apps are not counted. It never starts, stops or changes a process.

Protocol, with three runs per state on the same instance, world and route:

1. Launcher visible beside the game.
2. Launcher minimised.

Each run also records Play-to-spawn time from `launcher.log`, and FPS and 1% low from a tool the player already has, such as MangoHud. The maintainer starts the game. Nothing else heavy runs during a measurement. Results go in `docs/superpowers/specs/2026-12-19-game-boost-foundation-results.md`. Windows measurements belong to round 2.

## 6. Failure handling

- Discord, telemetry or presence failures never fail or delay a launch.
- If the startup task fails or panics, cleanup continues.
- If the monitor cannot read the child's status, it treats the run as exited with an unknown code, as today.
- If RAM detection fails, the current fallbacks stay.

## 7. Testing

Tests are written first and must fail before the change.

**Rust**
- Monitor decision: running, exited, empty slot, and a slot owned by a newer run.
- Cleanup plan for each ending, including no crash lock and no second `game-stopped` after Stop.
- Discord idle is skipped while a newer launch is active.
- `get_max_ram` arithmetic at 2, 4, 8 and 16 GB, through a pure helper.

**TypeScript (`bun test`)**
- Advice at 3,900, 5,900, 7,751, 8,000, 11,800, 15,800 and 31,800 MB.
- Advice never decreases from 2,000 to 64,000 MB, and never exceeds the cap.

**Manual, in the real app**
- Press Stop in a running game: Discord returns to the launcher page, the badge disappears for others, and `launcher.log` has the closing line.
- Close the game normally and force a crash: behaviour is the same as today.
- Press Stop, then Play at once: the new game keeps its Discord status and Stop button.
- Live Log still shows launcher and game lines.

**Checks:** `cargo check --lib`, `cargo test`, `bun test`, `bun run check:bridge`.

## 8. Documentation

Update `docs/CHANGELOG.md`. In `CLAUDE.md`, describe the new lifecycle order and add `src/lib/ramAdvice.ts` and the script. Correct its description of `src-tauri/config/`, which no code uses.

## 9. Files

| File | Change |
|---|---|
| `src-tauri/src/launcher.rs` | Run identity, post-spawn order, shared cleanup, `game-log` removal |
| `src-tauri/src/config.rs` | `get_max_ram` limit |
| `src/lib/ramAdvice.ts` (+ test) | RAM advice |
| `src/components/tabs/settingsTabs/RamSlider.tsx`, `GameTab.tsx` | Import the moved function |
| `src/components/tabs/ModPackTabs/InstanceSettingsModal.tsx` | Separate limit and system RAM |
| `scripts/measure-play.sh` | Baseline sampling |
| `docs/CHANGELOG.md`, `CLAUDE.md` | Documentation |

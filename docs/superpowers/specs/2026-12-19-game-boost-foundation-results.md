# Game Boost Round 1: Foundation — Results

**Date:** 2026-12-19
**Build:** 5.4.13, commit `7d42c48`, `bun run tauri build --no-bundle` (release)
**Machine:** Linux 7.3 (CachyOS), XFCE on X11, 4 cores, 7,751 MB RAM
**Instance:** SL Cartools: Forge 1.20.1, 17 mods, not linked to a server, `-Xmx3072M`, with GameMode and MangoHud

Clicks were sent to the real launcher window; results were read from `launcher.log`, the launcher's console output, the agent's files and the button colour on screen.

## Checks in the real app

| Check | Result |
|---|---|
| Stop a game at the main menu | Pass. Game gone and closing line written after 1.5 s, badge session file removed after 3.7 s, button back to Play |
| Kill Java from outside (`kill -9`) | Pass. "Minecraft was stopped" logged, button back to Play, session file removed |
| Stop during loading, then Play at once | Pass. The new game started about 0.3 s after the second click. Its own session file and token survived the old run's cleanup, the old closing line did not reach the new log, the agent reported `state=menu`, and the button still showed Stop |
| Close the game window | Pass. "Minecraft closed normally (exit code 0)", button back to Play, session file removed |
| Open Settings > Game | Pass. Saved 3072 MB unchanged, limit shown as 5.6 GB |

Not checked:
- What Discord shows, and whether other players see the badge appear and disappear.
- Live Log, and opening the instance settings dialog.
- A server pack with hotswap, a Discord that hangs, a 4 GB PC, Windows and macOS.

## Launch time

One run, so treat it as an example: the launcher needed 0.8 s from "Play pressed" to the Java process, after a 4.9 s sign-in refresh. The game reached "Sound engine started" 111 s after the click. A second load, straight after the first, took 68 s.

## Baseline at the main menu

Three 60 s runs per state, alternating. Each value is the median of one run.

| State | Launcher PSS (MB) | WebKit PSS (MB) | Launcher + WebKit CPU | Game CPU (%) |
|---|---|---|---|---|
| Visible | 18.5 / 27.7 / 26.4 | 69.7 / 212.6 / 215.7 | 0 / 0 / 0 | 39.0 / 19.0 / 17.1 |
| Minimised | 20.6 / 27.7 / 28.3 | 91.4 / 110.8 / 122.5 | 0 / 0 / 0 | 20.0 / 17.8 / 17.0 |

100 % CPU is one core. Mean CPU for the launcher and WebKit together stayed below 0.7 % of a core in every run.

### What this does and does not show
- On this machine, with Library open and the game at its menu, the launcher uses almost no CPU, visible or minimised. Round 2 should not expect a CPU gain here.
- Memory is the remaining cost: up to about 240 MB of PSS while visible. The runs are not steady. The system was swapping, which lowers PSS, so the difference between states is not proven.
- The first visible run followed the game's loading, which explains its higher game CPU.
- FPS and 1 % low were **not** measured, and neither was play inside a world. Other launcher pages, such as Home with news, banners and videos, may cost more than Library.
- WebView2 on Windows behaves differently and needs its own measurement.

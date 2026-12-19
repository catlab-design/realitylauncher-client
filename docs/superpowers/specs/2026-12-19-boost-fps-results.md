# Boost FPS: test results

Machine: AMD A8-9600 (4 cores, integrated Radeon R7), 7.75 GB RAM, Linux, X11, Mesa 26.2. Measured 2026-12-19 to 2026-12-20.

## Every set starts and enters a world

Each set was started through the launcher, entered a new world, stayed 60 seconds and closed with exit code 0.

| Loader | Minecraft | Result |
|---|---|---|
| Fabric | 1.20.1 | Passed. Passed again with Indium, next to Fabric API 0.92.13 and Continuity 3.0.0 |
| Fabric | 1.21.1 | Passed |
| Fabric | 1.21.11 | Passed |
| Fabric | 26.4.1 | Passed |
| Forge | 1.20.1 | Passed |
| NeoForge | 1.21.1 | Passed |

## FPS

Same world, position and video settings; 2048 MB heap on both sides; 60 seconds logged with MangoHud after CPU use levelled off. The order alternated between pairs. Discord, Spotify and a voice tool were open (about 10% CPU in total).

| Run | Fabric 1.21.1, no mods | Fabric 1.21.1, full set | Forge 1.20.1 pack, no Embeddium | Forge 1.20.1 pack, Embeddium |
|---|---|---|---|---|
| 1 | 54.6 | 84.5 | 24.0 | 33.9 |
| 2 | 56.9 | 79.7 | 29.3 | 29.1 |
| 3 | 56.2 | 80.3 | 26.7 | 39.9 |
| **Average FPS** | **55.9** | **81.5 (+46%)** | **26.7** | **34.3 (+28%)** |
| Average 1% low | 17.5 | 22.2 | 9.2 | 10.8 |

- **Fabric passes the rule set in the plan:** the slowest run with the set (79.7) beats the fastest without it (56.9).
- **The Forge pack does not pass the same rule.** It already had ModernFix, FerriteCore and ImmediatelyFast, so only Embeddium was switched. The average is higher, but one run with it (29.1) was level with the fastest run without it (29.3).
- These are numbers from one slow machine. The gain on others will differ.

An earlier Fabric pair (24.8 and 33.0 FPS at a 3 GB heap) was discarded: the machine was swapping.

## One crash while starting

One Forge start with Embeddium crashed with a `NullPointerException` in Forge's own loading window (`DisplayWindow.initRender` reading `FMLConfig`). The next start of the same files worked. Forge starts that window on a second thread while the main thread still writes the same config. It was scheduled at 00:17:20.5, and Forge found the Embeddium jar at 00:17:22.2. This points to a timing bug in Forge 47.4.29 rather than to the set. It was not reproduced.

## In the launcher

Checked in the release build: the checkbox appears only for supported versions and starts unticked; creating an instance with it ticked installs the set; the settings section installs and removes it; a player's own file in `mods/` stays; the mod list refreshes when settings close. Every installed file matched its SHA-512.

Covered by automated tests only: conflict messages, removal after a version or loader change, and the block while the game runs.

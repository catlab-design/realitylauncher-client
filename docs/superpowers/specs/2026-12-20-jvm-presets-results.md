# JVM presets: measured results

Measured 2026-12-20 in the real launcher and game: Fabric 1.21.1 with the Boost FPS set, GraalVM 25, 2 GB heap, the same saved world and view, AMD A8-9600 (4 cores), 7.75 GB RAM, Linux. Three runs of 60 s per preset in changing order, launcher restarted for each. Averages of the three runs:

| Preset | Average FPS (lowest to highest run) | 1% low | Memory (PSS) | Longest pause | Pauses per minute |
|---|---|---|---|---|---|
| Standard | 85.8 (84.8 to 87.2) | 24.5 | 1252 MB | 50 ms | 907 ms |
| Less stutter: ZGC | 85.4 (83.9 to 86.3) | 29.1 | 2402 MB | 3 ms | 13 ms |
| Average FPS: ParallelGC | 90.1 (87.9 to 91.4) | 29.3 | 1356 MB | 576 ms | 1000 ms |
| SerialGC (rejected) | 89.8 (86.6 to 92.3) | 23.0 | 1235 MB | 813 ms | 2109 ms |
| Save memory: G1, string deduplication, small free heap, compact headers | 81.3 (74.1 to 87.7) | 23.8 | 1146 MB | 36 ms | 1440 ms |

- Less stutter removes the pauses and costs about 1.1 GB.
- Average FPS gains about 5%, and the game froze for over half a second in every run.
- SerialGC was the first pick for Save memory. It saved nothing worth naming and froze the game for 0.8 s.
- Save memory now uses about 100 MB less than Standard. The FPS cost is uncertain: its runs spread more than the difference.

Limits: one PC, one scene, one minute, one Java. Less stutter on Java 8 to 20 uses Mojang's G1 settings and Save memory below Java 25 has no compact headers; they start on Java 17 (and Save memory on 21), but their effect was not measured, and Java 8 was not tried. The measured Save memory runs had no explicit `-XX:+UseG1GC`, which is Java's own choice on this PC.

An earlier set of 16 runs was thrown away: the flags had not reached the game. Those runs were all Standard and ranged from 76 to 93 FPS, so differences of a few FPS here mean little.

## [5.5.1] — 2026-12-31

### Fixed
- Selecting another account no longer brings back its old sign-in. This was listed under 5.4.16, but the 5.4.16 and 5.5.0 builds did not contain it.

### Perf
- The smooth JVM preset uses a smaller minimum young generation, so big modpacks collect less often while joining a server.

## [5.5.0] — 2026-12-31

### Added
- A new look for the whole launcher: squarer shapes, a new Home page with the servers that are online now, and a new Library, Wardrobe, About and sign-in.
- A new opening animation: the Reality logo is drawn, then the window grows into the launcher.
- Text size in Settings > Appearance & language: Normal, Large or Extra large.
- Switching pages plays a short colour sweep and shows the next page once it has loaded. Opening an instance grows its card into the page, and going back shrinks it again. Both are off with reduced motion.

### Changed
- Settings is a page instead of a window on top of the launcher, with fewer sections: language is under Appearance & language, sound and notifications have their own section, and updates are under Launcher.
- Signing in opens inside the page instead of in a pop-up.

### Fixed
- Checking a long list of mods for updates no longer freezes the launcher. Modrinth is now asked about all files at once instead of one by one.
- Reading mod lists, instances and Java installations no longer blocks the window.

### Perf
- Paging through mods in Install is faster: pages are remembered and the next one is loaded ahead.
- Minecraft skins are saved on this PC, so they are not downloaded again every time.
- The window opens sooner: nothing is loaded from the internet before the first picture, and icons and fonts come with the launcher.

## [5.4.16] — 2026-12-31

### Fixed
- Selecting a Microsoft account in the account list no longer brings back an old, expired sign-in. The launcher renewed the sign-in but kept the old one in the list, and selecting the account put it back.

## [5.4.15] — 2026-12-24

### Changed
- Linux: the launcher now checks once, in the background, whether WebKitGTK's faster DMABuf renderer works on this PC, and uses it from the next start if it does. It stays off (`WEBKIT_DISABLE_DMABUF_RENDERER=1`, as before) with NVIDIA's proprietary driver, on native Wayland, on remote displays, when the check fails, and when a start with it on never drew the window. The check runs again after a launcher, WebKitGTK, Mesa, kernel or GPU change. A `WEBKIT_DISABLE_DMABUF_RENDERER` you set yourself is left alone.

## [5.4.14] — 2026-12-22

### Added
- Downloads of server packs and modpacks show how much has arrived and the current speed.
- The log records the size, time, speed and host of slow or large downloads and of each batch, to tell a slow connection from a slow server.

### Fixed
- An interrupted mod or pack download continues where it stopped instead of starting over, when the server supports it. A download that keeps making progress is no longer given up after three interruptions.
- Server pack archives and `.mrpack` files no longer wait forever when the server stops sending data, and are retried.
- Cancel works right away even when no data is arriving.
- Files in the same folder that differ only in their extension no longer share one temporary file while downloading.

## [5.4.13] — 2026-12-19

### Added
- Boost FPS: add a tested set of performance mods to your own instance, either with a checkbox when creating it or later in its settings, and remove them again at any time. It adds only what is missing, checks for mods that don't work together, and never touches mods you added. Available for Fabric 1.20.1, 1.21.1, 1.21.11 and 26.4.1, Forge 1.20.1 and NeoForge 1.21.1; not offered for server packs.
- Reality Pack (`.rlpack`), the launcher's own pack format, for export and import. Besides the files it keeps the icon, banner, locked mods, memory and Java preset; mods found on Modrinth stay links, every file is checked when the pack is opened, and the memory is kept within what the PC allows. The format is described in `docs/rlpack.md`.
- Export an instance from its settings: as a `.mrpack` to share, with mods found on Modrinth kept as links, or as a `.zip` backup that Reality and Prism Launcher can import. You choose the files; worlds, server lists and screenshots start unticked, and logs and account files are never included.
- Java performance presets in Settings > Game and in each instance: Standard, Less stutter, Average FPS and Custom. The launcher turns a preset into options that fit the Java version in use and leaves them out if that Java refuses them. Arguments you already typed keep working as Custom.
- `scripts/measure-play.sh` (Linux, for developers) measures the memory and CPU use of the launcher, its WebKit processes and the game while playing.

### Fixed
- A download whose server stops sending data is now retried after 30 seconds without any, and reported if it keeps failing, instead of waiting forever.
- "Settings saved" no longer appears before an instance change is really saved; if saving fails, the page goes back to the saved values and says why.
- Dropping a modpack on the import window, or mods and packs on an instance page, works again.
- CurseForge packs: files keep their real names, and resource packs, shaders and datapacks go to their own folders instead of `mods`.
- Importing a pack no longer says it succeeded when files are missing or its settings couldn't be unpacked; it names the missing files.
- Importing a `.mrpack` skips files meant only for servers.
- A pack can no longer bring its own `instance.json`, which could set the Java path and arguments of the next launch.
- Dropping a mod or pack onto the page of the instance it is already in no longer empties the file.
- Pressing Stop now runs the same cleanup as closing the game: the tab-list badge and active-player presence end, the Discord status returns to the launcher page, and pack-update checks stop. Before, they kept running until the launcher closed.
- A slow or unreachable API or Discord right after the game starts no longer delays reading the game's output, which could stall the game while it was loading.
- Pressing Stop just after the game starts no longer leaves the launcher showing it as running.
- Recommended memory no longer jumps up on PCs that report slightly less RAM than their nominal size: an "8 GB" PC is advised 4 GB instead of 5.6 GB. Instance settings and Settings > Game now give the same advice and limit, and a 4 GB PC can no longer give the game all of its memory. Saved values are not changed.

### Perf
- The launcher no longer processes and sends an event for every line the game prints; nothing used those events.

## [5.4.12] — 2026-12-16

### Changed
- The default CatSkinC skin server comes from `https://github.com/catlab-design/CatSkinC-Data/raw/refs/heads/main/servers.json` (`globalIp`), with `storage-skin.notpumpkins.dev` built in for when it can't be fetched. Settings > Connections and the Wardrobe use that default for the placeholder, Reset and an empty field instead of a fixed host. A saved `storage-skin.catlabdesign.space` (lapsed) is moved to it when the Wardrobe opens and before each launch, so the in-game skin mod stops calling the dead host.

## [5.4.11] — 2026-12-16

### Fixed
- The Download button under Settings > Update downloads and installs the update inside the launcher (with progress, signature check and "Install and restart") instead of opening the download link in the browser.

## [5.4.10] — 2026-12-16

### Fixed
- Sign-in and other account errors now show the underlying cause (for example a DNS lookup failure, a TLS error or a timeout) instead of only "error sending request", so network problems on a player's PC can be told apart.
- Installed servers in the Library show their icon and banner again. The image links saved in each `instance.json` at install time point at `catlabdesign.space`; they are now moved to the working domain when the Library loads.

## [5.4.9] — 2026-12-16

### Fixed
- Microsoft sign-in no longer fails with "Could not request code" when the Reality API can't be reached right after start-up. Sign-in now waits for the start-up domain check, tries the API on both domains, and falls back to the built-in Microsoft client id when neither answers. The error message now says what failed.
- Links saved with the old domain (the CatSkinC default server, CDN download links, stored image URLs) move to whichever domain is working, in either direction. Since `notpumpkins.dev` became the primary domain, `catlabdesign.space` links were no longer moved.
- The backup API domain is used again when the primary is down; `api_url_for` had been fixed to `notpumpkins.dev` for every domain.

### Changed
- Reality API calls now use `api.reality.notpumpkins.dev` first; `api.reality.catlabdesign.space` remains the automatic backup when the primary `/health` check fails.

## [5.4.8] — 2026-12-16

### Fixed
- Auto-update works again. Since 5.1.0 the launcher checks each update's minisign signature (`<installer>.minisig`), but the GitHub release build never produced signature files, so every update was downloaded, failed the check, and was deleted without a message. The release build now signs every installer (and refuses to publish unsigned ones), and a failed update download shows an error and is retried after 5 minutes instead of never again for that version.
- The start-up update check no longer gets lost. It ran on the splash screen and announced the update before the listener that starts the download existed, so the next try came 30 minutes later. Auto-update now acts on the check result itself, 5 seconds after start-up and then every 30 minutes.

### Changed
- Updates come from GitHub Releases (`releases/latest/download/latest.json`) instead of the R2 CDN. The Reality API's `/launcher/latest` is the fallback. Installer downloads from `github.com` are allowed; the signature check is unchanged.
- Backup domain: every Reality service is also served on `notpumpkins.dev` with the same subdomains (for example `api.reality.notpumpkins.dev`). The launcher checks `api.reality.catlabdesign.space/health` at start-up and every 5 minutes; when it does not answer with the expected reply (down, or the domain lapsed), API calls, CDN update downloads, the CatSkinC default server and the Discord button move to `notpumpkins.dev` until it answers again.

## [5.4.7] — 2026-12-15

### Fixed
- Microsoft sign-in no longer leaves you unsure whether it worked. After you approve the code, the dialog now shows each step (approved, Xbox Live, Minecraft, account check, Reality) instead of the code that is no longer needed, and it can't be closed halfway through. While it waits, it says it is waiting for you in the browser and shows when the code expires.
- Microsoft sign-in no longer stops halfway when finishing it takes more than 5 seconds. Checks used to overlap: a second check re-sent the already-used code, got "Session expired", and stopped the flow. Checks now wait for each other, and Microsoft's "slow down" reply counts as still waiting instead of an error.
- An expired code, a declined sign-in or a failure now appears in the dialog with a "Get a new code" button; before, the dialog kept showing the old code with no message.

## [5.4.6] — 2026-12-15

### Fixed
- Discord Rich Presence elapsed timer no longer resets on every page change. Switching tabs used to re-run "enable Rich Presence", which restarted the timer and rewrote config.json; now the timer starts when the launcher opens (or Rich Presence is turned back on), and a game launch gets its own timer from Play.
- A page change right after turning Rich Presence on is no longer dropped while Discord is still connecting.
- When the game closes, Discord shows the launcher page you are on again instead of "On Main Menu / Choosing a server...".
- Windows: the game, Java detection, `java -version` checks and the Forge/NeoForge installer now work when a path has Thai (or other non-English) characters, such as a Thai Windows user name, on a PC whose language for non-Unicode programs isn't Thai. `java.exe` reads its command line and its own folder in that code page, so those characters became `?`. Paths it can't read are now passed in their Windows short (8.3) form. When the Windows user name or temp folder is affected, Java's temp folder and LWJGL's native extraction move to the instance's `natives/tmp`. If a drive has no short names, the launch log says to move the Minecraft folder to an English-only path.

## [5.4.5] — 2026-12-04

### Fixed
- Sign-in no longer fails with "Minecraft auth failed (HTTP 429 Too Many Requests)" from Mojang's `login_with_xbox`. The session now expires with the Minecraft token (about 24 hours) instead of the Microsoft access token (about 1 hour), so launches stop re-running the full Microsoft → Mojang sign-in every hour. Cloud requests rejected together now share one refresh: a refresh that finished in the last 60 seconds is reused instead of calling Mojang again for each request.

## [5.4.4] — 2026-12-03

### Fixed
- Launching a large modpack on Windows no longer fails with "The filename or extension is too long. (os error 206)". When the Java command line would go over the Windows limit, the JVM arguments are passed through an argument file (`<instance>/.reality/jvm-args.txt`, written in the system code page so non-ASCII paths still work). Java 8 has no argument files, so the classpath goes through the `CLASSPATH` environment variable instead. Game arguments, including the access token, stay on the command line.

## [5.4.3] — 2026-11-29

### Fixed
- Server mod sync no longer sits for a minute on a stalled download before reporting a failure. When a CDN accepts the connection but doesn't send response headers, the launcher now gives up after 15 seconds and retries; a temporary upstream outage fails in about 49 seconds instead of about 96. Downloaded file bodies still have no time limit, so large mods and modpacks keep working.
- Download errors now log the responding host and CDN headers (`via`, `x-served-by`, `x-cache`) plus each retry attempt, so a failure from an upstream CDN is distinguishable from a launcher bug.

## [5.4.2] — 2026-11-28

### Changed
- No default JVM flags are added to game launches anymore. The previous tuned string broke on newer Java versions; existing configs that still hold that exact string are cleared on startup, while custom arguments are kept.

## [5.4.1] — 2026-11-28

### Fixed
- Microsoft sign-in now retries a temporary HTTP 429 from Mojang's `login_with_xbox` endpoint (up to three attempts with a short, `Retry-After`-aware backoff), so a brief rate limit no longer fails the login or account link.
- Sign-ins no longer fail with "Invalid Minecraft certificate: stale signature" when the system clock is a few minutes off; the API now tolerates up to 30 minutes of clock skew.

## [5.4.0] — 2026-11-24

### Added
- Experimental: live pack updates (hotswap). It is off by default. A server owner turns it on for an instance in the management site (Pack › Settings › Experimental), and it works only for instances with a published pack.
  - While you play, the launcher checks the pack every minute. When a newer version is published, it downloads the changed files in the background and checks every file's size and checksums. When the server can't be reached, it checks less often, backing off to every 10 minutes.
  - If the update has resource packs, shader packs or config files, a prompt "Pack updated – apply now?" offers Apply / Later. Apply swaps those files and reloads resources once you are at the main menu. If you are in a world, the prompt says "Go to the main menu to apply".
  - Mods (`.jar`) and anything else are never swapped while the game runs. They show "Restart to apply" and are put in place at your next launch, before the normal sync.
  - If a live update fails, it says "Swap failed – will apply next launch". If the game crashes or closes within 10 seconds of an applied update, hotswap stays off for that pack version.
  - When the server owner turns hotswap off, the pending offer is withdrawn. "Disable hotswap on this PC" in Settings › Game turns it off locally.
  - With hotswap off, the game starts exactly as before. Player-installed and locked mods are never removed.
- The game starts with a small extra helper (`reality-hotswap.jar`), but only when hotswap is on for that launch.
- Requests to the Reality API now carry an `X-Launcher-Version` header, so the server can tell which features a launcher supports. Requests to other sites (Modrinth, CurseForge, downloads) don't carry it.
- Hotswap telemetry: offer, applied, restart required, failed and crash lock. Each event holds the loader, Minecraft version, launcher version and counts only, never file paths or tokens.

## [5.3.2] — 2026-11-21

### Added
- macOS: microphone support for in-game voice chat. The app bundle now declares `NSMicrophoneUsageDescription`, so when a voice-chat mod (or the Wardrobe "Test Mouth via Mic") opens the microphone, macOS shows the standard privacy prompt ("Reality Launcher would like to access the microphone") instead of blocking the access. Grant it in the prompt — or later under System Settings › Privacy & Security › Microphone — and the mic works.

## [5.3.1] — 2026-11-21

### Fixed
- Some players who play through Reality were missing the Reality logo in the tab list. Two causes:
  - The logo was matched only by the player's UUID, but many servers show a different UUID in the tab list than the one the launcher knows: offline-mode servers behind a proxy, and plugins such as TAB that draw their own tab rows. The logo now also matches by player name.
  - A player was only announced as a Reality player when the logo could be set up in their own game (it can't on Minecraft versions without the tab-list logo, or when the launcher couldn't get the game's names in time). They're now announced on every launch, so other players see their logo either way.

  Both players need 5.3.1 for name matching; a player on an older launcher still shows the logo on servers where the UUID matches.

## [5.3.0] — 2026-11-21

### Added
- Pack keybinds: a server pack can ship default key bindings (`reality/keybinds.json`). They are applied to `options.txt` on the first install of an instance and again on Repair; only `key_` lines named by the pack change, everything else in `options.txt` is kept.
- Keybind backups in instance settings (Installation tab): back up your keys manually, restore or delete a backup. The launcher also backs up automatically before Repair and before a restore. Backups are kept in the launcher data folder (`keybind-backups/<instance id>/`), 30 per instance (automatic ones are removed first). Restore is blocked while the game is running.
- Repair while the game is running still takes the keybind backup but leaves `options.txt` alone, because Minecraft writes its own settings back when it closes. Close the game and run Repair again to apply the pack's keys.
- Keybind entries in a pack that aren't valid Minecraft key names (for example values containing line breaks) are skipped, so a pack's keybinds can never add or change other lines in `options.txt`.
- Import Prism Launcher and MultiMC instance exports (`.zip` with `mmc-pack.json`) from Library › Import: Minecraft version and loader (NeoForge, Forge, Fabric, Quilt) come from `mmc-pack.json`, the name and icon from `instance.cfg`, and the `minecraft/` (or `.minecraft/`) folder is copied into the new instance. Mods listed in `.index/*.pw.toml` but not bundled in the export are downloaded from their recorded URL and hash-checked. Large exports are copied as a stream with progress and can be cancelled.

## [5.2.3] — 2026-11-10

### Security
- Windows: clicking a crafted link inside the launcher (mod/modpack descriptions from Modrinth or CurseForge, server pages, changelogs) could run commands on the computer. `open_url` passed the URL to `cmd /C start` unquoted, so characters such as `&` or `|` split off a second command. Links are now opened with `ShellExecuteExW` (no command interpreter), and on every platform the backend only accepts absolute `http`/`https` URLs with a host, re-serialised by a URL parser so spaces and quotes are percent-encoded. The frontend uses the same check (`src/lib/externalUrl.ts`) instead of `startsWith('http')`, which also let through look-alike schemes such as `http-foo:`.
- Downloads could be written outside the instance folder when a server or API returned a file name with `..`, a path separator or an absolute/drive path (GHSA-jxjf-mwvh-cw58): cloud sync of managed mods without a `path` (`fileName`), content installs from Modrinth/CurseForge (`filename`/`fileName`) and the temporary `.mrpack` download. These names now go through `fs_utils::safe_file_name` (one plain file name: no `/`, `\\`, `:`, NUL or control characters, not `.`/`..`); an unsafe name fails that file (cloud sync reports it as "Path traversal blocked"), and the `.mrpack` temp file falls back to `modpack.mrpack`. Local mod rename/delete use the same check.

## [5.2.2] — 2026-11-07

### Fixed
- With Figura installed, the Reality logo in the tab list was missing for players with a Figura avatar: their avatar head was drawn where the logo goes, and the head's own spot stayed empty (or showed the head twice). Figura draws the avatar head from the position the game passes to the head drawing, which the launcher only moved afterwards. The head position is now moved first, so the Figura head sits after the logo like every other head. Turning on Figura's panic mode was a workaround and is no longer needed.

## [5.2.1] — 2026-11-04

### Added
- Server banners can now be a GIF or a short looping video. On the Servers tab, the featured server and the server page play the video, muted, over the banner image; server cards, Home and the Library show a still from the video. The video doesn't play with Performance mode or reduced motion on, pauses while the launcher is minimized or hidden, and the still is shown if the video can't play (MP4 on Linux systems without `gst-libav`; WebM is the safe choice). Server owners add the video from the management site.

## [5.2.0] — 2026-11-04

### Added
- Auto-updates are now cryptographically verified. Each released installer is signed with minisign in CI, and the launcher verifies the downloaded package against an embedded public key (fetching the detached `<installer>.minisig` from the CDN) before it is ever renamed into place, stashed, or run — including on the silent install-on-exit path. A missing, malformed, or mismatched signature deletes the download and aborts the update, so a tampered or wrong-origin package can't be installed. Download and signature URLs are also restricted to an allowlist of trusted hosts (`cdn.reality.catlabdesign.space`, `gitlab.com`), so a tampered release manifest can't redirect the client to an arbitrary host.
- Settings › Java › Download Java from: Amazon Corretto (default) or Oracle GraalVM. With GraalVM chosen, Install and automatic installs of Java 21 and 25 download Oracle GraalVM (`java/graalvm-jdk-<version>`); Java 8 and 17 still come from Corretto, since Oracle no longer offers GraalVM for them. Java that's already installed is kept and still used.
- Discord Rich Presence follows the game: the second line shows "Playing in Main Menu", "Playing Singleplayer" or "Playing with N online" (N = players in the server's tab list), reported by the in-game agent every 2 s (Minecraft 1.19–1.21.x, the versions with the tab-list badge; others show "Playing"). For server instances the third line is "By <team>" (the team that made the instance, or its owner), instead of the player name; the player name stays on the avatar tooltip.
- Discord Rich Presence on the Servers tab shows "Picking a Server" with the name and logo of the server on screen (the featured one, or the one whose page is open), and your avatar, like while playing. Leaving the tab goes back to the usual status.
- Java arguments now have a default (`-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+DisableExplicitGC`, accepted by Java 8–25). It's filled in once for players who never set their own, can be edited any time in Settings › Game & Performance, and "Use Default" restores it. Instances with their own arguments keep them.

### Fixed
- Mods a player added to a server instance themselves (from Explore or dropped into `mods/`) were deleted by the next sync or launch with auto-update on, because every sync removed any jar the server didn't ship. Syncs now remember which mods they installed (`.reality/managed-mods.json`) and only remove those the server has since dropped; everything else the player added is kept. On the first sync after updating, before that record exists, mods installed from the launcher's Explore tab and locked mods are kept.
- Disabling a mod that a server admin added to a server instance didn't stick: the next sync or launch saw `<mod>.jar` missing and downloaded it again, so the mod came back enabled. Syncs (pack v2, `.mrpack`, managed and per-file server mods, overrides) now treat `<file>.disabled` as the installed copy: it's checked in place, a newer version from the server is written there so the mod stays disabled, and the enabled copy older syncs re-downloaded next to it is removed.
- Forge instances without a chosen Forge build failed with `Forge installer download failed: HTTP 404 Not Found (…/forge/1.20.1-latest/forge-1.20.1-latest-installer.jar)`: the launcher put the word "latest" into the download URL. An empty, "latest" or "recommended" loader version is now resolved to a real build before install (Forge from its promotions, NeoForge/Fabric/Quilt to their newest build) and saved on the instance, so later launches reuse the installed loader.
- NeoForge instances failed to install with HTTP 404: the launcher put the Minecraft version in front of the NeoForge version (`neoforge/1.21.1-21.1.264/…`), but NeoForge for 1.20.2+ is published as `neoforge/21.1.264/…`. NeoForge for 1.20.1 now uses its own `net.neoforged:forge:1.20.1-47.1.x` artifact. The game now also finds the patched NeoForge client jar at launch. The NeoForge version list for 1.20.1, which was empty, now lists those builds, newest first.
- NeoForge 1.21.1 crashed at start with `IllegalStateException: Duplicate key …gson-2.10.1.jar`: libraries listed by both NeoForge and the vanilla version it builds on (gson, guava, log4j, slf4j, …) went on the classpath twice. Each library is now added once, and the loader's copy is kept. After that it failed with `ResolutionException: Module minecraft contains package …`: NeoForge 1.20.2+ loads the game jar itself, so the launcher no longer also puts a client jar on the classpath for it.
- NeoForge 1.20.2+ kept the default window title (`Minecraft NeoForge* 1.21.1`) instead of the Reality Launcher one: NeoForge puts the modified-game star after its name, which the agent didn't recognise as Minecraft's default title.
- Forge/NeoForge still failed to install with `Processor failed, invalid outputs` on Linux distros with zlib-ng (Arch, CachyOS, Fedora 40+) when no distro OpenJDK was installed. The launcher now downloads a Temurin JRE of the same version once (`java/installer-jre-<version>`, about 45 MB) and runs only the loader installer with it; Temurin has its own zlib. The download shows as launch progress, and the game still runs on the usual Java.
- Game Logs, left open across a new Play press, could keep the previous launch's lines and pick up the new launch log from the middle when the new log had already grown past the old one by the next poll; the game's rotated `latest.log` had the same problem. A new log file is now detected by its creation time (file size is still the fallback), so Game Logs starts over for each launch.
- First launch of a Forge/NeoForge instance was cancelled with "Launch cancelled: no progress for 5 minutes" while the loader installer was still working (slow connection or CPU): the installer ran silently, so the Play watchdog saw no progress, and the installer kept running after the cancel. Its output now counts as launch progress (shown as "Installing Forge: …"), its phases (`Downloading libraries`, `Building Processors`, `Task: …`) and the path of its full log appear in Game Logs, a minute without output logs its last line, and cancelling a launch stops the installer. It also no longer blocks a background worker thread while it runs.
- Launcher sounds were silent on Linux systems without GStreamer's "good" plugins (`GStreamer element autoaudiosink not found`). The `.deb` now depends on `gstreamer1.0-plugins-good` and the `.rpm` on `gstreamer1-plugins-good`. The AppImage now bundles GStreamer and its plugins, so it doesn't rely on the system's.

### Changed
- Discord Rich Presence no longer shows "Playing X/Y" (launcher members in game / members) for server instances; see the new in-game status above.

## [5.1.0] — 2026-10-22

### Added
- Game Logs now start at the Play press: the launcher writes its own log for each launch (`<instance>/logs/launcher.log`) with the sign-in check, session status, server file sync, client/libraries/assets checks, Java, mod loader, memory, how long each slow step took, early game errors that never reach `latest.log` (bad JVM flags, out of memory), and the game's exit code. Game Logs shows it above Minecraft's own log and clears when a new launch starts. Sensitive text is censored in both logs: tokens, passwords, e-mail and IP addresses, the home folder in paths, and the player name.
- Settings › Game & Performance › Native Wayland (Wayland sessions only), off by default.
- Settings › Game & Performance › Linux performance (Linux only): toggles to run the game under MangoHud (`mangohud --dlsym`, in-game FPS/frame-time overlay) and Feral GameMode (`gamemoderun`). Each toggle is disabled with an install hint when the tool isn't on PATH.
- In-game branding: the game window title is now `<instance name> | Reality Launcher (<game version>-<launcher version>)` and the window icon is the instance icon (the Reality logo when the instance has none). Only Minecraft's default title and icon are replaced, so modpacks/mods that set their own keep them. "Reality Launcher" also shows on the title screen and the F3 debug screen. Done with a small bundled Java agent (`agent/`) that patches LWJGL's window title and Forge/NeoForge's title-screen branding; vanilla/Fabric/Quilt show it through `--versionType`.
- Reality badge in the multiplayer tab list (1.19–1.21.x, all loaders): players currently playing through Reality Launcher (including yourself) get a small Reality logo in front of their head (1.19.3+; before the name on servers without heads and on 1.19–1.19.2). Works on any server, visible to Reality users. The launcher registers the running game with the API (`/presence/*`, needs the matching backend), installs a tiny badge resource pack, and the agent patches the tab list using names resolved from Mojang/Fabric/Forge mappings.

### Fixed
- Installing or syncing a server pack could report every pack file as failed ("199 file(s) failed to download — the modpack is incomplete") when the one big layer download broke or two syncs ran at once: the layer went to a fixed temp file shared by all syncs, and a failed layer failed all of its files. Each sync now uses its own temp file, files from a layer that didn't download or unpack are fetched one by one from their own URLs (with retries), and the error now includes the first failure's reason.
- Wayland: blank or crashing launcher windows ("Error 71 (Protocol error)", NVIDIA), no centering, and broken moving/resizing of the launcher window; Minecraft 1.20.2+ switching to native Wayland, where the window icon and position don't work. On Wayland sessions the launcher and the game now run through XWayland by default (`GDK_BACKEND=x11`; the game gets no `WAYLAND_DISPLAY`). The Native Wayland setting turns this off, and then disables NVIDIA explicit sync for WebKitGTK. Variables set by the player are left alone.
- "Game launch timed out" fired 2 minutes after pressing Play even while the launch was still working (server mod sync, downloads, Forge installer). In the Library the game then opened anyway after the error; in the Servers tab the launcher killed the game as soon as it started, so a slow first launch of a server pack could never succeed. The timeout now only trips after 5 minutes with no progress at all, abandons the launch cleanly (new `cancel_launch` command, which never touches a game that is already running), and a late result no longer clears the state of a newer launch.
- Pressing Play could hang silently: the account refresh that runs before every launch (up to 8 requests to the API, Microsoft, Xbox and Minecraft) had no overall time limit. It is now capped at 30 s with a clear error, and its outcome and duration are logged (`[Auth] Refresh …`).
- Game Logs opened from the Servers tab showed no logs for server instances: it was given the server's cloud id instead of the local instance folder, so it read a `latest.log` that doesn't exist. It now uses the same local-id lookup as Play.
- Forge/NeoForge install failed on Linux distros that ship zlib-ng (Arch, CachyOS, Fedora 40+) with `Processor failed, invalid outputs` / checksum mismatches. The bundled Corretto JDK compresses through the system zlib-ng, which produces different jar bytes than Forge expects. The loader installer now runs with an installed JDK that bundles its own zlib (same or newer major) when one is available; otherwise the error explains the cause.
- Game Logs: lines were split into two entries when a poll landed mid-line; only complete lines are read now.
- Game Logs: a non-UTF-8 byte or a read starting mid-character dropped a whole chunk of log silently; logs are now decoded lossily.
- Game Logs: Forge logs (`[22Oct2026 13:50:53.856] …`) showed no timestamps.
- Game Logs: stack-trace lines were labelled INFO and hidden by the ERROR/WARN filters; untimestamped lines now inherit the level of the line above.
- Game Logs: Reload rendered the full log uncapped and kept tailing from the old offset (duplicate lines); it now restarts the tail.
- Loader installer failures no longer dump the installer's entire output (~20k lines) into the error; only the last 40 lines are kept.

### Perf
- **Faster launches.** Steps that redid the same work on every launch are now cached (dev-build timings for a Forge 1.20.1 server pack, before the change):
  - window icon: decoding and resizing the instance icon and Minecraft's default icons (12.2 s);
  - client jar: re-hashing the ~25 MB jar, now checked by size and date after its first verification (2.6 s);
  - tab-list badge names: re-hashing and re-parsing ~10 MB of mappings (1.2 s);
  - server sync: two independent API requests now run at the same time.
- The console log prints how long each launch step took (`[Launcher] Stage …`).

## [5.0.2] — 2026-10-20

### Fixed
- Game install/launch could fail with `Rename error: …\assets\objects\xx\<hash> - The system cannot find the file specified (os error 2)`. Asset names that share a hash were downloaded twice at once into the same temp file; assets are now de-duplicated and each download uses its own temp file.

## [5.0.1] — 2026-10-18

### Perf
- **Snappier while installing or syncing:**
  - Components subscribe to only the store fields they use, instead of whole stores.
  - The install-progress toast subscribes to progress on its own.
  - The shell, overlays and tabs are memoized, with stable callbacks (`useStableCallback`).
  - Result: progress ticks no longer re-render the whole app (app renders during a 3s progress burst: 26 → 3).
- **Smoother scrolling on Servers:** scrolling no longer re-renders the app on every scroll event (renders 125 → 11 per scroll pass).
- **Faster tab switching for Library and Install:** they stay mounted after the first visit and are hidden instead of torn down, so going back keeps their view and data without rebuilding. Their full-bleed/immersive layout and scroll effects pause while hidden (`src/lib/tabKeepAlive.ts`).
- **Less work while the window is hidden:** looping animations, the rainbow-mode timer and the Home news autoplay pause (`src/lib/pageVisibility.ts`).
- **Faster startup:** startup loads 696 KB of JS instead of 1,998 KB (−65%):
  - tabs other than Home load on demand (`React.lazy`) and are prefetched once the app is idle;
  - vendor code is split into `vendor-react` / `motion` / `gsap` / `markdown` / `skinview3d` chunks;
  - the changelog modal and its markdown stack load on first open.
- **Smaller assets:**
  - The datapack badge icon shrank from a 1.47 MB PNG to a 1 KB WebP.
  - The unused Prompt 300 font weight was dropped.
- **Rust release profile:** thin LTO, `codegen-units = 16`, stripped symbols, `opt-level = 3`.

### Fixed
- Servers › Explore was always empty: the public server list built its request from `window.API_URL`, an Electron-era global that nothing sets under Tauri, so the URL threw and the error was swallowed. The list and the post-update "What's new" changelog now use a shared API base (`src/lib/apiBase.ts`).
- Library and Install, which now stay mounted, reload their instance lists every time you return to them, so instances created or installed elsewhere show up right away.

### Added
- **Performance mode** (Settings › Appearance, off by default) for slower PCs:
  - turns off backdrop blur, page/tab transitions and hover motion (`MotionConfig reducedMotion="always"`), and decorative looping animations;
  - suspends Rainbow Mode while on, without changing the saved choice;
  - loading spinners and skeletons keep running (`src/lib/performanceMode.ts`, `:root[data-perf-lite]`).
- Dev-only performance bench:
  - Run `VITE_PERF_BENCH=1 VITE_PERF_BENCH_EXIT=1 bun run tauri dev`.
  - It cycles tabs, scrolls Install/Servers, fakes a progress burst and runs behavior checks.
  - It prints `PERF_REPORT <json>` via the debug-only `dev_perf_report` command.
  - It is not included in production builds.

## [5.0.0] — 2026-10-18

### Added
- Mirror GitLab releases to GitHub Releases (`mirror:github`, opt-in via `MIRROR_GITHUB_RELEASE`)
- Launcher self-update: re-checks every 30 minutes while open, auto-downloads, then restarts into the new version after a 15-second countdown ("Restart now" / "Later"); while a game is running, or after "Later", the update installs silently when the launcher closes (`set_install_update_on_exit`)
- Windows runs the NSIS installer passively (`/P /R /UPDATE`, progress bar only, relaunches when done); macOS swaps the `.app` out of the downloaded `.dmg` after exit (old bundle kept until the copy succeeds, quarantine flag cleared); Linux replaces the running AppImage in place — falls back to opening the package when the app can't replace itself (deb/rpm installs, read-only locations)
- Server gallery: images uploaded in the Portal show under the server description and in a landscape "Read more" story modal with a 16:9 viewer, thumbnails and lightbox
- Official / Partner verification badges on servers and the instance page
- Server status cards (IP, favicon, live MOTD) and arrow-scrolled rails (`ScrollStrip`) for server carousels and the hero thumbnail rail
- Library "continue playing" hero and Home quick-link tiles inside the news hero
- Skin Manager 3D preview room (white tiles and light tubes, MineDevice-style pixel art) behind the skin model
- Shared motion presets (`src/lib/motion.ts`) with reduced-motion support: page and panel transitions, showcase hero entrances, cascading mod-list rows
- RAM slider presets shared between Settings › Game and the instance Java tab (`RamSlider`, `RamPresetChips`)
- Pack v2 sync: installs server packs from their manifest and layers

### Changed
- About links to the GitLab project (GitLab icon and label)
- CI moved from GitHub Actions to GitLab CI (`.gitlab-ci.yml`): MR/main build check, tag- or manually-triggered multi-platform build, R2 upload and GitLab Release
- Full v5 redesign: title-bar text navigation, Home news billboard, Steam-style Server List, redesigned settings, Install (Explore), instance page, server detail page, Skin Manager, login/CatID/Microsoft modals and toasts with a step log
- Navigation renamed: Modpacks → Library (ไลบรารี), Explore → Install (ติดตั้ง)
- The instance "add content" browser is now the same UI as the Install page (toolbar, list, preview)
- Library cards show the icon beside the name at the top; the auto-update badge is a switch
- Discord Rich Presence (crate 1.x) shows the server / instance name as the activity name while playing
- CatSkinC follows the current mod API and takes its default host from the published `servers.json` (`globalIp`, cached hourly), falling back to `storage-skin.catlabdesign.space`
- Caches with stale-while-revalidate for the server list and images, Install search results and project details, and Home news (with a loading skeleton)

### Fixed
- Saved accounts no longer disappear after login or on a cloud auth error; "Invalid Minecraft access token" on CatID link/refresh fixed by sending a Mojang player-certificate proof (the API can't reach Mojang from Workers)
- Fabric/Quilt instances failed to launch with no main class: the loader profile libraries (loader, intermediary, mixin, asm) were never downloaded
- The progress toast stayed open after a launch's mod sync completed
- The custom background image was never saved: the persisted store exceeded the localStorage quota before the disk save ran
- CatSkinC sync failed with `error sending request for url (https://storage-api.catskin.space/auth/session)`: saved hosts on the retired `catskin.space` domain are migrated to the current default (and rewritten in the instance's `catskinc.json` so the mod follows)
- `default_catskinc_url()` recursed forever when the default host was the built-in one
- Opening an instance from the Library kept the Library's scroll position instead of starting at the top
- Tab indicator pills could land misaligned during page transitions
- The update toast claimed the update "will install on next launch" although nothing installed it

## [4.2.1] — 2026-08-23

### Security
- Replaced the native OpenSSL TLS backend with rustls (`reqwest` `default-features = false` + `rustls-tls`), removing the `openssl` crate from the dependency tree entirely — clears all eight tracked rust-openssl advisories (heap buffer overflows, out-of-bounds reads/writes, undefined behavior)
- Upgraded Vite 5 → 6.4.3, clearing every tracked Vite advisory: the Windows `server.fs.deny` bypass, the optimized-deps path traversal, the launch-editor NTLMv2 hash disclosure (dev-only), and the `.map` handling path traversal
- Updated transitive Rust dependencies across the board (`cargo update`: bytes, time, rand, serde_with, rustls-webpki, and others) to pick up patched releases
- Replaced URL substring matching (`url.includes("discord.gg")`) in ServerDetailView social-link handling with parsed-hostname checks — closes both CodeQL `incomplete-url-substring-sanitization` alerts

### Fixed
- Cloud/server features no longer fail with stale-session errors: every authenticated cloud request (joined servers, join/leave, cloud install/sync, integrity check, invitations, notifications) now detects a 401, transparently force-refreshes the session's API token once (Microsoft chain re-mints it server-side), and retries with the fresh token — a 401 is always rejected before execution, so the retry can never duplicate work; only if the retry also fails does the user see the session-expired prompt
- Cloud manifest/metadata/mod-list fetches used during installs and syncs self-heal the same way, including their ETag-cached revalidation paths
- CurseForge/Modrinth modpacks using NeoForge were installed as Vanilla — the CurseForge manifest loader detection only knew "forge"/"fabric" and the mrpack dependency check had no "neoforge" case; both now detect NeoForge (and CurseForge Quilt) and extract the loader version correctly (`neoforge-21.1.77` → `21.1.77`, legacy `neoforge-1.20.1-47.1.104` → `1.20.1-47.1.104`)
- NeoForge instances launched against the vanilla client jar: the patched-client-jar lookup used the bare loader version while the Maven layout uses `{mc}-{loader}` (e.g. `1.21.1-21.1.77`), so the NeoForge client jar was never found on the classpath; install-time verification, classpath building, and native fingerprinting now all use the same resolved version, and legacy MC-prefixed version strings no longer get the MC version duplicated
- Forge/NeoForge installs could leave missing loader libraries and cryptic launch failures: the installer download had no HTTP-status or integrity check (a Maven error page could be saved as the installer JAR), and the library list produced by the installed loader was never ensured by the launcher — installers are now verified (HTTP status, JAR signature, published Maven SHA-1) and the loader's libraries are downloaded through the retrying download engine after install, including on later launches so partial installs self-repair

## [4.2.0] — 2026-08-19

### Added
- `cancel_migrate` command + `migrate-progress` / `migrate-cancelled` events — the Settings > Game Data Folder flow now shows live progress with a cancel button
- `check_dir_empty` command — picking a non-empty folder prompts to create a `RealityLauncher` subfolder instead of silently failing
- Free-space check before copy (destination must have room for the current folder size)
- Rename fast-path: same-volume moves use `fs::rename` and finish instantly instead of copying
- `install_update` now copies `config.json`/`session.json` to `*.pre-update` before launching the installer; on next start, a missing or unreadable data file is automatically restored from that backup, so even a destructive installer (e.g. an NSIS package that installs or uninstalls into the data folder) can no longer wipe the user's game folder choice and account
- Config and session persistence hardening: writes are atomic (temp file + rename, same pattern as the download engine), unreadable files are kept as `*.bak-<timestamp>` before anything overwrites them, and `minecraft_dir`/`java_path` are salvaged even when the rest of the config file is unparseable
- Open-source README rework with screenshots and unified branding, plus macOS Gatekeeper troubleshooting notes for unsigned builds (#1)
- i18n keys `clearing_cache`, `clearing`, `select_all` (en + th) and `install_as_new_instance`, `loading_versions`, `downloads` (en)

### Changed
- Settings labels corrected: "Select .minecraft folder" / "Game Folder (.minecraft)" → "Select launcher data folder" / "Game Data Folder" (layout is not vanilla-compatible)
- `modpack_cancel_install` now cancels all active per-operation tokens (`cancel_all_active`) instead of flipping a global flag

### Removed
- Dead pre-install wiring and the never-implemented instance export feature: `instancesPreInstall` / `instancesExport` / `instancesExportCancel` / `instanceCancelAction` removed from the `api.ts` bridge and `env.d.ts`, the export tab and its progress toasts deleted, and `progressStore` no longer carries export state (#9, #1)

### Fixed
- Full builds (`tauri build` / CI) failed with 22 `cannot find op_guard in the crate root` errors — the module was declared in `lib.rs` but missing from `main.rs`'s module list
- macOS update check requested the server's `downloads.macos` key, but the server publishes `downloads.mac` — the in-app updater on macOS silently found no download; the platform key now matches (`mac`)
- Downloaded update installers were saved with the URL's percent-escaped filename literally (e.g. `reality-update-Reality%20Launcher_4.1.0_…`) — the name is now URL-decoded before writing to disk
- A `config.json` missing one optional key (e.g. `ramMB`, `closeLauncherOnGameStart`, `discordRpcEnabled`, `autoUpdateEnabled`, `theme` — written by an older build or truncated by a crash) no longer makes the entire file unreadable and silently resets the launcher to defaults, which made the app "forget" the user's game folder after an update; missing keys now deserialize to safe defaults (`ramMB` → 4096) and `minecraft_dir` survives
- Launcher folder migration is failure-safe: on any error mid-copy (or cancelled), the partially-created destination is deleted and the config is rolled back, so the migration can be retried instead of leaving a broken half-copied folder that blocks future attempts
- Migration save-failure no longer deletes the moved folder on the rename path (the new location was the only copy) — the move is kept and the user is told the config is stale; a copy-path migration still rolls back safely when persisting fails (#1)
- Migration now emits `instances-updated` so the instance list refreshes after the move — previously it kept showing paths under the old folder until app restart
- Install/sync operations and game launch are blocked while a folder migration runs (and vice versa) with a shared exclusive operation guard, preventing two processes writing the same instance folders concurrently
- Skip copying the stale `config.json` during migration — the launcher re-writes its own config on next start, so the migrated instance would otherwise inherit the old launcher's settings
- `config_set` rejects a `minecraft_dir` that isn't an absolute existing path; `reset_config` preserves `minecraft_dir`, `java_path`, and `java_paths` (#13, #14)
- Instance ids like `..`, `.`, empty, or containing path separators can no longer escape the instances folder — unsafe ids are clamped to a `__invalid__…` sub-folder and unique-id generation sanitizes/falls back (#2)
- Mod/resourcepack/datapack filenames are sanitized before toggle/delete so `../` or absolute paths can't target files outside the instance dir (#3)
- Launch arguments printed to stdout no longer leak the Microsoft access token (`[REDACTED]`) (#4)
- Killing a game bumps a launch generation counter; a stale launch whose sync phase outlived a kill/relaunch aborts instead of registering an orphaned, unstoppable process, and `kill_game` now emits `game-stopped` (#5, #16)
- Installs/syncs/repairs now guard against overlapping with migrations and each other (`instance_check_integrity`, `instance_install_content`, `content_download_to_instance`, `instances_delete`, `instances_duplicate`); deleting a running instance is rejected (#6, #17)
- Cancel is per-operation: a Cancel request marks only currently-registered operations, and starting a new install no longer wipes a cancel the user already pressed (#7)
- All-failed modpack/cloud installs now emit a terminal error event and delete the broken instance instead of leaving the UI stuck at 99% (#8)
- Global install-progress handler no longer hijacks the UI during a launch's server-mod sync (sync-* events are ignored unless an install/repair is actually in flight), and sync events no longer trigger a fake "complete" at 100% mid-operation (#2, #3)
- Cancel handler resets install state even when the cancel command rejects (modal can no longer stick), and repair no longer shows a contradictory error toast after a user cancel (#4, #9)
- ServerMenu launch now has the same 120s timeout as ModPack, so a stalled backend launch can't lock all play buttons forever (#5)
- LiveLog pause no longer clears the log view or resets the tail offset — pause state is tracked via a ref so the poll loop keeps its position (#6)
- JoinInstanceDialog success timeout no longer fires after the user closed the dialog (#11)
- `link_catid` timestamp was interpreted as seconds instead of milliseconds, producing a 1970-01-01 expiry sent to the server — now `from_timestamp_millis` (#10)
- `login_catid` no longer panics on a response missing `token` (#11)
- Concurrent `auth_refresh` calls coalesce behind a single-flight lock; a second caller re-checks expiry instead of double-refreshing (#15)
- Asset-index verified markers are keyed by index id + sha1 of the index file, so a re-downloaded index invalidates the stale marker and assets are re-verified (#12)
- Fixed double-encoded Thai mojibake fallback strings in Explore/ModPack toasts

## [4.1.1] — 2026-08-02


### Fixed
- Auto Update toggle now actually auto-downloads updates in the background when enabled, matching its stated description (install still requires the manual "Install & Restart" button)
- `download_update` now streams to a `.tmp` file and only renames it onto the final path after a full, error-free download, so a dropped connection can no longer leave a truncated installer marked as successfully downloaded
- Guard `download_update` against concurrent invocations (e.g. auto-update firing while the user also clicks Download) with an in-flight flag, preventing two writers racing on the same installer file
- Remove a duplicate, unconditional `onUpdateAvailable`/`onUpdateDownloaded` listener block in `LauncherApp.tsx` left over from the Electron migration — it fired alongside the auto-update listener on every event, producing conflicting duplicate toasts
- Skip re-triggering `downloadUpdate()` for a version already being/been auto-downloaded — `check_latest_version` re-emits `update-available` on every re-check (app launch, opening Settings > Update, manual check), which was restarting the download each time
- `download_update` now short-circuits and re-announces the existing file when the requested version was already downloaded and is still on disk, instead of re-fetching the whole installer

## [4.1.0] — 2026-07-23

### Fixed
- Add `-XstartOnFirstThread` for macOS M1 — LWJGL/GLFW was crashing on launch with `ExceptionInInitializerError`
- Wire `instance.java_arguments` into `build_jvm_args` — custom JVM args set in the UI were being silently ignored
- Fix mod list cache: replace `dir_mtime` comparison with `file_count` to avoid stale cache on macOS where directory mtime may not update when .jar files are added

## [4.0.3] — 2026-07-23

### Fixed
- Remove 30s total request timeout from HTTP_CLIENT which killed large modpack/JAR downloads exceeding 30 seconds (#1)
- Forward cancel flag to retry loop so mid-download cancellation actually works (#2)
- Replace stale one-time cancel snapshot with dynamic AtomicBool check through the full download lifecycle (#3)
- Fix race condition between kill_game and game launch that could orphan a spawned child process (#4)
- Remove phantom `instanceId` parameter sent from TypeScript to parameterless Rust `kill_game` (#5)
- Replace `.unwrap()` on semaphore acquire with proper error propagation in modpack.rs and launcher.rs (#6)
- Replace `.unwrap()` on JSON serialization with `?` propagation in launcher.rs (#7)
- Use `CANCELLED_SENTINEL` constant instead of hardcoded `"Cancelled"` string in cloud.rs (#8)
- Log warning for panicked download tasks instead of silent discard (#9)
- Add `console.warn` fallback when RAM prefetch fails instead of empty `catch {}` (#10)

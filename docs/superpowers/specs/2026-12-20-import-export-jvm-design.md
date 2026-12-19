# Import repair, instance export and JVM presets

Approved in chat on 2026-12-20. Order: import, export, presets. Branch `feat/import-export-jvm`, on top of `feat/boost-fps`.

## 1. Import

| Problem | Fix |
|---|---|
| File drops use the DOM `drop` event, but Tauri takes file drops over and the DOM never gets a path | `useFileDrop(active, onDrop)` listens to `tauri://drag-enter/-drop/-leave`; used by the import dialog and the instance content tabs |
| Every CurseForge file becomes `mods/<project>_<file>.jar` | Read `/curseforge/file/<project>/<file>` for the real name and SHA-1. `.jar` goes to `mods`; anything else asks for the project's class: 12 `resourcepacks`, 6552 `shaderpacks`, 6945 `datapacks`, 6 `mods`. Another class is listed as missing |
| Missing files and failed overrides still say "installed" | Override errors join `failedFiles`; the UI names the missing files |
| `.mrpack` files marked `env.client = "unsupported"` are downloaded | Skipped for imports. Server sync is left alone: a wrongly marked mod there would be deleted from players |

## 2. Export

`export.rs`, opened from Instance settings > General. Local instances only, like Duplicate: server packs belong to their server.

- `instance_export_files(id)` lists what can be exported, two levels deep, with sizes. Deeper content belongs to its folder.
- `browse_export_path(name, format)` opens the save dialog.
- `instance_export({instanceId, format, paths, destination, name, version})` writes `<destination>.part`, then renames. Progress event `export-progress {instanceId, done, total}`; the existing `modpack_cancel_install` cancels. Rejects `game-running`, `busy`, `cancelled`, `nothing-selected`, `loader-version-unknown`, or a message.

**Never listed:** hidden names, `logs`, `crash-reports`, `natives`, `essential`, `downloads`, `instance.json`, `icon.png`, `classpath.txt`, `usercache.json`, `usernamecache.json`, `command_history.txt`, `*.log`, and known account files (`ias.json`, anything with `accounts.json` in its name). The check runs again while writing, at every depth.

**Ticked at first:** `mods`, `config`, `defaultconfigs`, `resourcepacks`, `shaderpacks`, `datapacks`, `kubejs`, `scripts`, `options.txt`. Everything else, worlds, `servers.dat` and screenshots included, starts unticked. The backup format says that worlds are not included until ticked.

- **`.mrpack`:** files in `mods`, `resourcepacks` and `shaderpacks` are looked up on Modrinth by SHA-512. Matches become links with both hashes; the rest goes in `overrides/`. If Modrinth can't be reached, everything is bundled and the result says so. Only `cdn.modrinth.com` links are written.
- **`.zip` (Prism):** `mmc-pack.json`, `instance.cfg`, `icon.png`, `minecraft/`. Reality's importer reads it back.

## 3. JVM presets

`jvmPreset` in config.json and instance.json: `standard`, `smooth`, `throughput`, `low-memory`, `custom`. The backend turns a preset into flags at launch, from the Java major version that will really run:

| Preset | Flags |
|---|---|
| standard | none |
| smooth | Java 21+: ZGC (`ZGenerational` on 21 and 22 only, later versions default to it). Older: the G1 settings Mojang ships for PCs without ZGC |
| throughput | ParallelGC |
| low-memory | G1 with string deduplication and a small free heap, plus compact object headers on 25+ (see `2026-12-20-jvm-presets-results.md`) |
| custom | `javaArguments` |

- No stored preset: instance arguments, else global arguments, work exactly as before. An instance without a preset or arguments follows the global choice; choosing "use the launcher setting" clears both.
- Before launch the preset's flags are tried with `java <flags> -version`. If Java refuses them, the game starts without them and the launch log says so. The answer is cached per Java, flags and memory size. Custom arguments are not filtered.
- A preset that doesn't measure differently from standard is reported, with a proposal to drop it.

## Order of work

1. Import backend, then file drops and messages.
2. Export backend, then dialog.
3. Presets backend, then UI.
4. Real launcher checks: import, export and re-import, launch each preset.
5. Measure presets while the PC is idle.

Each step: failing test, code, suites, changelog, commit. No merge, push or release.

# Game Boost Round 4: Boost FPS — Design

**Date:** 2026-12-19
**Status:** Approved in brainstorming, awaiting spec review
**Repo touched:** `realitylauncher-client`
**Order:** Done before rounds 2 and 3, because those need a Windows PC to test and this round can be tested on the maintainer's Linux machine.

## 1. Goal

A player who builds their own instance can add a tested set of performance mods in one click, and remove it just as easily.

Large packs already ship these mods (five of the maintainer's seven instances do). The launcher therefore adds **only what is missing** and never replaces a mod that is already there.

### Success criteria

- Every supported row below starts Minecraft and enters a test world with the whole set installed.
- Installing is all or nothing. Removing never touches a file the launcher did not add, or one changed since.
- A measured before/after comparison exists for one real instance. If it shows no improvement, the feature is not called "Boost FPS" and the maintainer decides what to do with it.
- The launcher shows no FPS numbers or promises.

### Out of scope

Server packs (any instance with `cloudId`), Quilt, EntityCulling (its licence needs the author's permission), Iris and shaders, OptiFine, video-setting presets, updating an installed set automatically, and a catalog served from the API.

## 2. Catalog

A file bundled with the launcher, `src-tauri/resources/boost-catalog.json`, pins exact builds. "Latest from Modrinth" was rejected because nobody would have tested the combination; an API catalog was rejected as too much for a first version.

| Loader | Minecraft | Mods |
|---|---|---|
| Fabric | 1.20.1 | Sodium 0.5.13, Lithium 0.11.4, FerriteCore 6.0.1, ImmediatelyFast 1.5.6 |
| Fabric | 1.21.1 | Sodium 0.8.15, Lithium 0.15.4, FerriteCore 7.0.3, ImmediatelyFast 1.6.15 |
| Fabric | 1.21.11 | Sodium 0.8.15, Lithium 0.21.4, FerriteCore 8.2.0, ImmediatelyFast 1.14.4 |
| Fabric | 26.4.1 | Sodium 0.9.4, Lithium 0.27.1, ImmediatelyFast 1.18.0 |
| Forge | 1.20.1 | Embeddium 0.3.31, FerriteCore 6.0.1, ImmediatelyFast 1.5.6, ModernFix 5.28.10 |
| NeoForge | 1.21.1 | Sodium 0.8.15, Lithium 0.15.4, FerriteCore 7.0.3, ImmediatelyFast 1.6.15 |

All builds were listed as releases on Modrinth on 2026-12-19. They have not been run together yet: **a row that fails its in-game test is removed before release.**

- A row matches on exact Minecraft version and loader. Anything else is "not supported yet".
- Each entry holds the mod's name, mod ID, equivalent mod IDs, Modrinth project and version IDs, file name, download URL, size, SHA-512 and conflict list.
- A row sets the minimum loader version its mods declare: Fabric 0.15.0 (1.20.1), 0.16.0 (1.21.1), 0.18.0 (1.21.11) and 0.20.1 (26.4.1), Forge 46.0.1, NeoForge 21.1.262. An older loader is reported as the reason, and is not changed.
- Files are downloaded from Modrinth at install time and never bundled, to respect the mods' licences.

## 3. Deciding what to add

The backend reads the mod ID of every `mods/*.jar` and `mods/*.jar.disabled` and gives each catalog mod one state:

| State | When |
|---|---|
| **Add** | Nothing equivalent is present |
| **Already there** | The same mod, or an equivalent such as Rubidium for Embeddium, is enabled |
| **Turned off** | It is present but disabled. The player chose that, so it is left alone |

The whole set is **blocked**, with a reason, when:
- OptiFine, OptiFabric, Canvas or VulkanMod is enabled;
- an enabled mod is on the conflict list of a mod that would be added (see below);
- the loader is older than the row needs;
- the game is running, or another operation holds the guard;
- the instance is linked to a server.

**Conflict lists.** The pinned jars declare mods they refuse to run with, often only older versions: Sodium 0.8.15 for 1.21.1 rejects Iris below 1.8.13, for example. Fabric then refuses to start the game. Each catalog entry therefore carries the conflicts its jar declares, as a mod ID and a version limit. The message names the mod and the version it needs. If the installed version cannot be compared, the set is blocked rather than risked. Disabled mods never conflict.

A jar whose ID cannot be read is ignored, except that OptiFine is also recognised by file name. Mods nested inside other jars are not inspected. If every mod is already there, the screen says so and offers no install button.

## 4. Install

1. Recompute the plan in the backend. The frontend's copy is only for display.
2. Download the missing files to `.reality/boost-staging/` through `download.rs`, which retries and verifies SHA-512.
3. When all are verified, check that no target file name exists, then move them into `mods/`.
4. Write `.reality/boost.json` and the content links, so the mod list shows their icons and source.

If any step fails, files already moved are deleted again, staging is cleared, and the instance is as it was. Leftover staging from a crash is cleared by the next install.

`boost.json` holds a schema number, the Minecraft version and loader, and for each added file its name, mod ID and SHA-512. It is written before the first move, so a crash halfway still leaves a record that removal can use.

## 5. Remove

For each recorded file, look for it under its name and its `.disabled` name:
- SHA-512 matches: delete it and its content link.
- It differs: keep it and tell the player.
- It is missing: ignore it.

Then delete `boost.json`. Mods that were "already there" are not in the record, so they stay.

**When the player changes the Minecraft version or loader**, an installed set no longer fits. The launcher removes it with the same rules and says so; the player can install the set for the new version, if one exists.

**Duplicating an instance** also copies `boost.json`, so the copy's set can be removed too.

## 6. Interface

**Create instance:** a "Boost FPS" checkbox, **unticked**, shown only when the chosen version and loader have a catalog row. After the instance is created, the set is installed with visible progress. If that fails, the instance still exists and a message points to its settings for a retry.

**Instance settings:** a "Boost FPS" row, hidden for server packs.

| Situation | Row shows |
|---|---|
| Not installed | Button that opens the list from section 3, with a confirm button |
| Installed | Number of mods added, and a Remove button |
| Not supported or blocked | The reason, no button |

All text is in English and Thai. "Boost FPS" is a working name that depends on the measurement in section 8.

## 7. Components

| Unit | Responsibility |
|---|---|
| `src-tauri/resources/boost-catalog.json` | Pinned rows |
| `src-tauri/src/boost.rs` | Catalog, plan, install, remove, and the commands `boost_supported`, `boost_plan`, `boost_install`, `boost_remove` |
| `src-tauri/src/instances.rs` | Remove the set on version or loader change; copy the record on duplicate |
| `BoostSection.tsx` in `ModPackTabs/` | The settings row and its confirmation list |
| `CreateInstanceModal.tsx` | The checkbox |

`boost.rs` takes an instance directory and a catalog as arguments, so tests need neither the network nor the real catalog. A new module must be declared in both `lib.rs` and `main.rs`.

## 8. Testing

**Rust, with temporary folders and small fake jars**
- Plan: each state, equivalents, disabled mods, each blocking mod, an old loader, an unsupported version, a server pack.
- Install: success; one bad hash leaves `mods/` unchanged; an existing file name is never overwritten; a crash after the first move can still be removed.
- Remove: only matching files go; a changed file is kept; a disabled copy is found; unrelated mods stay.
- Catalog: every row parses, has unique mods, HTTPS Modrinth URLs, safe file names and 128-character hashes.
- A version change removes the set, and a duplicate carries the record.

**Opt-in network check:** a script confirms that every pinned file still exists on Modrinth with the same hash.

**In the real app, on this machine**
- For each row: create a fresh instance with the checkbox ticked, reach the main menu, enter a new test world, and look for errors in the log.
- Install on and remove from a copy of SL Cartools; its other mods are unchanged.

**Measurement:** a copy of SL Cartools, with and without the set. Same test world, position, view and settings, frame cap and V-Sync off. MangoHud logs average FPS and 1 % low. At least three runs each, alternating, with nothing else heavy running. SL Cartools already has FerriteCore, ImmediatelyFast and ModernFix, so this mainly measures Embeddium. A fresh Fabric 1.21.1 instance, with and without the whole set, shows the effect for a new instance.

The player's own instances and worlds are never used directly; tests run on copies and new worlds, which are deleted afterwards.

## 9. Documentation

Update `docs/CHANGELOG.md` and `CLAUDE.md` (structure, commands, and a gotcha on pinned builds and the record file). Record the measurements in `docs/superpowers/specs/2026-12-19-boost-fps-results.md`.

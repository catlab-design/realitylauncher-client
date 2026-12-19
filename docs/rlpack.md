# Reality Pack (`.rlpack`)

The pack format of Reality Launcher: a zip file with `rlpack.json`, the packed files and, if the instance has them, an icon and a banner. The MIME type is not registered; treat it as `application/zip`.

```
rlpack.json
icon.png
banner.webp
files/mods/own-mod.jar
files/config/mod.toml
```

`rlpack.json` is the first entry and describes the whole pack, so a reader such as Reality Portal needs no other entry to show it.

```json
{
  "formatVersion": 1,
  "name": "My Pack",
  "version": "1.0.0",
  "minecraft": "1.21.1",
  "loader": { "type": "fabric", "version": "0.20.1" },
  "icon": "icon.png",
  "banner": "banner.webp",
  "settings": { "ramMB": 4096, "jvmPreset": "smooth", "lockedMods": ["own-mod.jar"] },
  "files": [
    { "path": "mods/sodium.jar", "size": 1500000, "sha512": "…", "downloads": ["https://cdn.modrinth.com/…"] },
    { "path": "mods/own-mod.jar", "size": 20480, "sha512": "…" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `formatVersion` | yes | `1`. A launcher that meets a higher number asks the player to update |
| `name`, `minecraft`, `files` | yes | |
| `version` | no | The pack's own version, free text |
| `loader` | no | `type` is `fabric`, `quilt`, `forge` or `neoforge`; `null` or absent means vanilla |
| `icon` | no | Name of an entry |
| `banner` | no | Name of an entry (`png`, `jpg`, `webp`, `gif`) or an `https://` link |
| `settings.ramMB` | no | Suggested memory. Lowered to what the PC allows |
| `settings.jvmPreset` | no | `standard`, `smooth`, `throughput` or `low-memory`; anything else is ignored |
| `settings.lockedMods` | no | File names in `mods/` |

Each item of `files`:

- `path`: relative to the instance, with `/`. Switched-off mods keep their `.disabled` ending.
- `size` in bytes and `sha512` in hex, always present.
- The content is the entry `files/<path>`. If there is none, the first `https://` link in `downloads` is used.

## Rules for readers

- Skip fields you don't know. New optional fields don't raise `formatVersion`.
- A new `loader.type`, or any change an older launcher would get wrong, needs a higher `formatVersion`.
- Check `sha512` of every file, packed or downloaded. Leave out a file that doesn't match and name it.
- Refuse paths that leave the instance, and launcher, log and account files (`never_exported` in `src-tauri/src/export.rs`).

## Not in a pack

Java paths, typed Java arguments, accounts, logs, play time and the address of the last server joined (`lastServer` in `options.txt`). Worlds, server lists and screenshots are only there if the maker ticked them.

import { expect, test } from "bun:test";
import { exportErrorText, importErrorText, initialPaths, leafPaths, selectionSize, selectionState } from "./export";
import type { ExportNode } from "../types/launcher";

const file = (path: string, size: number, ticked = true): ExportNode => ({ name: path, path, type: "file", size, ticked });
const mods: ExportNode = { name: "mods", path: "mods", type: "directory", size: 3, ticked: true, children: [file("mods/a.jar", 1), file("mods/b.jar", 2)] };
const world: ExportNode = { name: "W", path: "saves/W", type: "directory", size: 50, ticked: false };
const saves: ExportNode = { name: "saves", path: "saves", type: "directory", size: 50, ticked: false, children: [world] };

test("a folder listed without children counts as one choice", () => {
    expect(leafPaths(saves)).toEqual(["saves/W"]);
    expect(leafPaths(mods)).toEqual(["mods/a.jar", "mods/b.jar"]);
});

test("only ticked entries start selected", () => {
    expect(initialPaths([mods, saves, file("servers.dat", 1, false)])).toEqual(["mods/a.jar", "mods/b.jar"]);
});

test("state and size follow the selection", () => {
    const some = new Set(["mods/b.jar"]);
    expect(selectionState(mods, some)).toBe("mixed");
    expect(selectionState(saves, some)).toBe("off");
    expect(selectionState(saves, new Set(["saves/W"]))).toBe("on");
    expect(selectionSize([mods, saves], new Set(["mods/b.jar", "saves/W"]))).toBe(52);
});

test("known errors get their own message", () => {
    expect(exportErrorText("game-running")).toBe("export_game_running");
    expect(exportErrorText(new Error("busy"))).toBe("boost_busy");
    expect(exportErrorText("a.txt: denied")).toBeNull();
});

test("pack errors tell the player what to do", () => {
    expect(importErrorText("pack-too-new")).toBe("import_pack_too_new");
    expect(importErrorText("invalid-pack")).toBe("import_invalid_pack");
    expect(importErrorText("File not found")).toBeNull();
});

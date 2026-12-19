import { expect, test } from "bun:test";
import { baseName, hasExtension, shortList, formatBytes } from "./files";

test("the name of a dropped file, on both path styles", () => {
    expect(baseName("/home/a/My Pack.mrpack")).toBe("My Pack.mrpack");
    expect(baseName("C:\\Users\\สมชาย\\pack.zip")).toBe("pack.zip");
});

test("extensions are matched without case", () => {
    expect(hasExtension("/a/PACK.ZIP", [".mrpack", ".zip"])).toBe(true);
    expect(hasExtension("/a/zip", [".zip"])).toBe(false);
});

test("long lists are cut", () => {
    expect(shortList(["a", "b"])).toBe("a, b");
    expect(shortList(["a", "b", "c", "d", "e"])).toBe("a, b, c +2");
});

test("sizes are readable", () => {
    expect(["0", "512", "1536", "1073741824"].map((n) => formatBytes(Number(n)))).toEqual(["0 B", "512 B", "1.5 KB", "1 GB"]);
});

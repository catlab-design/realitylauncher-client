import { expect, test } from "bun:test";
import { globalPreset, instancePreset } from "./jvmPreset";

test("arguments from before presets show as custom", () => {
    expect(globalPreset({ javaArguments: "-Xms1G" })).toBe("custom");
    expect(globalPreset({ javaArguments: "" })).toBe("standard");
    expect(globalPreset({ javaArguments: "-Xms1G", jvmPreset: "smooth" })).toBe("smooth");
});

test("an instance follows the launcher until it has its own choice", () => {
    expect(instancePreset({})).toBe("inherit");
    expect(instancePreset({ javaArguments: null })).toBe("inherit");
    expect(instancePreset({ javaArguments: "" })).toBe("standard");
    expect(instancePreset({ javaArguments: "-Xms1G" })).toBe("custom");
    expect(instancePreset({ jvmPreset: "low-memory" })).toBe("low-memory");
});

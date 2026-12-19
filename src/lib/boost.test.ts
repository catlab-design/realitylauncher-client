import { describe, expect, test } from "bun:test";
import { boostBlockText, boostErrorText, boostView } from "./boost";
import { enTranslations } from "../i18n/translations-en";
import { thTranslations } from "../i18n/translations-th";
import type { BoostPlan } from "../types/launcher";

const plan = (over: Partial<BoostPlan> = {}): BoostPlan => ({
    blocked: null,
    installedCount: 0,
    mods: [
        { id: "a", name: "A", version: "1", state: "add" },
        { id: "b", name: "B", version: "1", state: "present" },
    ],
    ...over,
});

describe("boostView", () => {
    test("offers the set when something is missing", () => {
        expect(boostView(plan())).toBe("available");
    });

    test("has nothing to offer when every mod is there or turned off", () => {
        const mods = plan().mods.map((m, i) => ({ ...m, state: i ? "present" : "disabled" }) as const);
        expect(boostView(plan({ mods }))).toBe("complete");
    });

    test("shows the reason when blocked", () => {
        expect(boostView(plan({ blocked: { code: "unsupported" }, mods: [] }))).toBe("blocked");
    });

    test("keeps an installed set removable even when blocked", () => {
        expect(boostView(plan({ installedCount: 3, blocked: { code: "unsupported" } }))).toBe("installed");
    });
});

describe("boostBlockText", () => {
    test("says which version a conflicting mod needs", () => {
        expect(boostBlockText({ code: "conflict", name: "Iris", rule: "<1.8.13" }))
            .toEqual(["boost_conflict_update", { name: "Iris", version: "1.8.13" }]);
        expect(boostBlockText({ code: "conflict", name: "Iris", rule: "<=1.10.7" }))
            .toEqual(["boost_conflict_update_above", { name: "Iris", version: "1.10.7" }]);
        expect(boostBlockText({ code: "conflict", name: "OptiFine", rule: "*" }))
            .toEqual(["boost_conflict", { name: "OptiFine" }]);
    });

    test("covers the other reasons", () => {
        expect(boostBlockText({ code: "loader-too-old", needs: "0.16.0" })).toEqual(["boost_loader_old", { needs: "0.16.0" }]);
        expect(boostBlockText({ code: "game-running" })[0]).toBe("boost_game_running");
        expect(boostBlockText({ code: "rejected-by", name: "Addon", modName: "Sodium" }))
            .toEqual(["boost_rejected", { name: "Addon", mod: "Sodium" }]);
        expect(boostBlockText({ code: "version-unknown", name: "Iris" })).toEqual(["boost_version_unknown", { name: "Iris" }]);
        expect(boostBlockText({ code: "unsupported" })[0]).toBe("boost_unsupported");
    });
});

test("errors say what went wrong", () => {
    expect(boostErrorText("game-running")).toEqual(["boost_game_running"]);
    expect(boostErrorText(new Error("busy"))).toEqual(["boost_busy"]);
    expect(boostErrorText("partly-installed")).toEqual(["boost_partly_installed"]);
    expect(boostErrorText("file-exists: sodium.jar")).toEqual(["boost_file_exists", { file: "sodium.jar" }]);
    expect(boostErrorText("sodium.jar: offline")).toBeNull();
});

test("both languages have the same boost texts and parameters", () => {
    const params = (text: string) => [...text.matchAll(/\{+(\w+)\}+/g)].map((m) => m[1]).sort();
    const pick = (all: Record<string, string>) =>
        Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("boost_")).map(([k, v]) => [k, params(v)]));
    const en = pick(enTranslations);
    expect(Object.keys(en).length).toBeGreaterThan(20);
    expect(pick(thTranslations)).toEqual(en);
});

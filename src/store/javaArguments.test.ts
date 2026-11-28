import { describe, expect, it } from "bun:test";
import { DEFAULT_JAVA_ARGUMENTS, migrateJavaArguments } from "./javaArguments";

describe("java arguments defaults", () => {
    it("passes no extra JVM flags by default", () => {
        expect(DEFAULT_JAVA_ARGUMENTS).toBe("");
    });

    it("clears the old tuned default from existing configs", () => {
        expect(
            migrateJavaArguments(
                "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+DisableExplicitGC",
            ),
        ).toBe("");
    });

    it("treats an unset value as no flags", () => {
        expect(migrateJavaArguments(undefined)).toBe("");
        expect(migrateJavaArguments("")).toBe("");
    });

    it("keeps custom arguments", () => {
        expect(migrateJavaArguments("-Xms2G -Dfoo=bar")).toBe("-Xms2G -Dfoo=bar");
    });
});

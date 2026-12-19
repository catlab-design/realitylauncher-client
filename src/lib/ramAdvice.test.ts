import { describe, expect, test } from "bun:test";
import { recommendedRamFor } from "./ramAdvice";

describe("recommendedRamFor", () => {
    test("follows the advice table", () => {
        for (const [system, advice] of [
            [2000, 2048], [3900, 2048], [5900, 3852], [6999, 4096], [7751, 4096], [8000, 4096],
            [11800, 6144], [15800, 8192], [31800, 16384],
        ]) {
            expect(recommendedRamFor(system, 65536)).toBe(advice);
        }
    });

    test("never falls as system RAM rises, and respects the cap", () => {
        let previous = 0;
        for (let mb = 2000; mb <= 64000; mb += 50) {
            const advice = recommendedRamFor(mb, 65536);
            expect(advice).toBeGreaterThanOrEqual(previous);
            expect(recommendedRamFor(mb, 3000)).toBeLessThanOrEqual(3000);
            previous = advice;
        }
    });

    test("unknown system RAM or cap falls back to 4096", () => {
        expect(recommendedRamFor(0, 8192)).toBe(4096);
        expect(recommendedRamFor(8000, 0)).toBe(4096);
    });
});

import { describe, expect, test } from "bun:test";
import type { AuthSession } from "../types/launcher";
import { withLiveTokens } from "./accountTokens";

const remembered: AuthSession = {
    authType: "microsoft", username: "Player", uuid: "u1", catidLinked: true,
    accessToken: "old", refreshToken: "old-refresh", apiToken: "old-api", expiresAt: 1000,
};
const live: AuthSession = {
    authType: "microsoft", username: "Player", uuid: "u1",
    accessToken: "new", refreshToken: "new-refresh", apiToken: "new-api", expiresAt: 2000,
};

describe("withLiveTokens", () => {
    test("takes renewed tokens and keeps everything else", () => {
        expect(withLiveTokens(remembered, live)).toEqual({
            ...remembered, accessToken: "new", refreshToken: "new-refresh", apiToken: "new-api",
            expiresAt: 2000, tokenExpiresAt: 2000,
        });
    });

    test("never mixes two accounts", () => {
        expect(withLiveTokens(remembered, { ...live, uuid: "u2" })).toBe(remembered);
        expect(withLiveTokens(remembered, { ...live, authType: "catid" })).toBe(remembered);
    });

    test("keeps a copy that lasts longer, also one from a fresh sign-in", () => {
        const fresh = { ...remembered, expiresAt: undefined, tokenExpiresAt: 3000 };
        expect(withLiveTokens(fresh, live)).toBe(fresh);
    });

    test("does nothing without a backend session or token", () => {
        expect(withLiveTokens(remembered, null)).toBe(remembered);
        expect(withLiveTokens(remembered, { ...live, accessToken: undefined })).toBe(remembered);
    });

    test("keeps the old refresh and API tokens when the backend has none", () => {
        const result = withLiveTokens(remembered, { ...live, refreshToken: undefined, apiToken: undefined });
        expect(result.accessToken).toBe("new");
        expect(result.refreshToken).toBe("old-refresh");
        expect(result.apiToken).toBe("old-api");
    });
});

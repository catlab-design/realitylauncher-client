import type { AuthSession } from "../types/launcher";

/** Whether both records are the same account. */
export function isSameAccount(a: AuthSession, b: AuthSession): boolean {
    return a.uuid === b.uuid && a.authType === b.authType;
}

/**
 * The remembered account with the tokens the backend holds for it. Only the backend sees renewed tokens, so
 * the remembered copy goes stale. A copy that is known to last longer than the backend's stays as it is.
 */
export function withLiveTokens(remembered: AuthSession, live: AuthSession | null | undefined): AuthSession {
    if (!live?.accessToken || !isSameAccount(remembered, live) || live.accessToken === remembered.accessToken) {
        return remembered;
    }
    const rememberedExpiry = remembered.expiresAt ?? remembered.tokenExpiresAt ?? 0;
    if (rememberedExpiry > (live.expiresAt ?? 0)) return remembered;
    return {
        ...remembered,
        accessToken: live.accessToken,
        refreshToken: live.refreshToken ?? remembered.refreshToken,
        apiToken: live.apiToken ?? remembered.apiToken,
        expiresAt: live.expiresAt ?? undefined,
        tokenExpiresAt: live.expiresAt ?? undefined,
    };
}

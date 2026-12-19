import type { TranslationKey } from "../i18n/translations";
import type { BoostBlockReason, BoostPlan } from "../types/launcher";

type BoostText = [TranslationKey, Record<string, string>?];

export type BoostView = "installed" | "blocked" | "complete" | "available";

/** An installed set wins over any block, so it can always be removed. */
export function boostView(plan: BoostPlan): BoostView {
    if (plan.installedCount > 0) return "installed";
    if (plan.blocked) return "blocked";
    return plan.mods.some((m) => m.state === "add") ? "available" : "complete";
}

export function boostBlockText(reason: BoostBlockReason): BoostText {
    switch (reason.code) {
        case "game-running":
            return ["boost_game_running"];
        case "loader-too-old":
            return ["boost_loader_old", { needs: reason.needs }];
        case "conflict": {
            const { name, rule } = reason;
            if (rule.startsWith("<=")) return ["boost_conflict_update_above", { name, version: rule.slice(2) }];
            if (rule.startsWith("<")) return ["boost_conflict_update", { name, version: rule.slice(1) }];
            return ["boost_conflict", { name }];
        }
        case "rejected-by":
            return ["boost_rejected", { name: reason.name, mod: reason.modName }];
        case "version-unknown":
            return ["boost_version_unknown", { name: reason.name }];
        default:
            return ["boost_unsupported"];
    }
}

export function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** What an install, removal or version change error means, if it is a known one. */
export function boostErrorText(error: unknown): BoostText | null {
    const text = errorText(error);
    if (text.startsWith("file-exists: ")) return ["boost_file_exists", { file: text.slice("file-exists: ".length) }];
    switch (text) {
        case "game-running":
            return ["boost_game_running"];
        case "busy":
            return ["boost_busy"];
        case "partly-installed":
            return ["boost_partly_installed"];
        default:
            return null;
    }
}

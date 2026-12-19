import type { TranslationKey } from "../i18n/translations";
import type { BoostBlockReason, BoostPlan } from "../types/launcher";

export type BoostView = "installed" | "blocked" | "complete" | "available";

/** An installed set wins over any block, so it can always be removed. */
export function boostView(plan: BoostPlan): BoostView {
    if (plan.installedCount > 0) return "installed";
    if (plan.blocked) return "blocked";
    return plan.mods.some((m) => m.state === "add") ? "available" : "complete";
}

export function boostBlockText(reason: BoostBlockReason): [TranslationKey, Record<string, string>?] {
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
        default:
            return ["boost_unsupported"];
    }
}

export function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export function boostErrorKey(error: unknown): TranslationKey | null {
    switch (errorText(error)) {
        case "game-running":
            return "boost_game_running";
        case "busy":
            return "boost_busy";
        default:
            return null;
    }
}

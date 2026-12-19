import type { TranslationKey } from "../i18n/translations";
import type { ExportNode } from "../types/launcher";
import { errorText } from "./boost";

/** The paths behind a node. A folder listed without children is one choice that holds everything in it. */
export function leafPaths(node: ExportNode): string[] {
    return node.children?.length ? node.children.flatMap(leafPaths) : [node.path];
}

export function initialPaths(nodes: ExportNode[]): string[] {
    return nodes.filter((node) => node.ticked).flatMap(leafPaths);
}

export function selectionState(node: ExportNode, selected: ReadonlySet<string>): "on" | "off" | "mixed" {
    const paths = leafPaths(node);
    const count = paths.filter((path) => selected.has(path)).length;
    if (count === 0) return "off";
    return count === paths.length ? "on" : "mixed";
}

export function selectionSize(nodes: ExportNode[], selected: ReadonlySet<string>): number {
    return nodes.reduce((sum, node) => {
        if (node.children?.length) return sum + selectionSize(node.children, selected);
        return selected.has(node.path) ? sum + node.size : sum;
    }, 0);
}

const ERROR_KEYS: Record<string, TranslationKey> = {
    "game-running": "export_game_running",
    "busy": "boost_busy",
    "cancelled": "export_cancelled",
    "nothing-selected": "export_nothing_selected",
    "loader-version-unknown": "export_loader_unknown",
};

/** What an export error means, if it is a known one. */
export function exportErrorText(error: unknown): TranslationKey | null {
    return ERROR_KEYS[errorText(error)] ?? null;
}

const IMPORT_ERROR_KEYS: Record<string, TranslationKey> = {
    "pack-too-new": "import_pack_too_new",
    "invalid-pack": "import_invalid_pack",
};

/** What an import error means, if it is a known one. */
export function importErrorText(error: string): TranslationKey | null {
    return IMPORT_ERROR_KEYS[error] ?? null;
}

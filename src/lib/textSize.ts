import type { LauncherConfig } from "../types/launcher";

export type TextSize = NonNullable<LauncherConfig["textSize"]>;

export const TEXT_SCALE: Record<TextSize, number> = { normal: 1, large: 1.15, xlarge: 1.3 };

export function applyTextSize(size: LauncherConfig["textSize"]) {
    document.documentElement.style.setProperty("--text-scale", String(TEXT_SCALE[size ?? "normal"] ?? 1));
}

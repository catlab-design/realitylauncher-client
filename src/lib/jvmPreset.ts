import type { GameInstance, JvmPreset, LauncherConfig } from "../types/launcher";

/** "inherit" only exists in the UI: the instance stores no choice of its own. */
export type JvmChoice = JvmPreset | "inherit";

// Mirrors `choose` in jvm_preset.rs: arguments stored before presets existed count as custom.
const fromArguments = (args: string): JvmPreset => (args.trim() ? "custom" : "standard");

export function globalPreset(config: Pick<LauncherConfig, "javaArguments" | "jvmPreset">): JvmPreset {
    return config.jvmPreset ?? fromArguments(config.javaArguments);
}

export function instancePreset(instance: Pick<GameInstance, "javaArguments" | "jvmPreset">): JvmChoice {
    if (instance.jvmPreset) return instance.jvmPreset;
    return instance.javaArguments == null ? "inherit" : fromArguments(instance.javaArguments);
}

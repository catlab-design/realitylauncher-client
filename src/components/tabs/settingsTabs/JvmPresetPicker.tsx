import { useEffect, useRef, useState } from "react";
import { playClick } from "../../../lib/sounds";
import type { JvmChoice } from "../../../lib/jvmPreset";
import { useTranslation } from "../../../hooks/useTranslation";
import { fieldClass, fieldStyle } from "./SettingsUI";

const PRESETS = [
    { id: "standard", title: "jvm_standard", desc: "jvm_standard_desc" },
    { id: "smooth", title: "jvm_smooth", desc: "jvm_smooth_desc" },
    { id: "throughput", title: "jvm_throughput", desc: "jvm_throughput_desc" },
    { id: "low-memory", title: "jvm_low_memory", desc: "jvm_low_memory_desc" },
    { id: "custom", title: "jvm_custom", desc: "jvm_custom_desc" },
] as const;

const INHERIT = { id: "inherit", title: "jvm_inherit", desc: "jvm_inherit_desc" } as const;

interface JvmPresetPickerProps {
    value: JvmChoice;
    customArguments: string;
    /** Instances can follow the launcher setting. */
    allowInherit?: boolean;
    language: "th" | "en";
    colors: any;
    onSelect: (choice: JvmChoice) => void;
    onCustomArguments: (args: string) => void;
}

export function JvmPresetPicker({ value, customArguments, allowInherit, language, colors, onSelect, onCustomArguments }: JvmPresetPickerProps) {
    const { t } = useTranslation(language);
    const [draft, setDraft] = useState(customArguments);
    useEffect(() => setDraft(customArguments), [customArguments]);

    const saveDraft = () => {
        if (value === "custom" && draft !== customArguments) onCustomArguments(draft);
    };
    // Closing the page with Escape removes the field without a blur event.
    const latestSave = useRef(saveDraft);
    latestSave.current = saveDraft;
    useEffect(() => () => latestSave.current(), []);

    return (
        <div className="space-y-2">
            <div role="radiogroup" aria-label={t("jvm_preset")} className="grid gap-2 sm:grid-cols-2">
                {(allowInherit ? [INHERIT, ...PRESETS] : PRESETS).map((preset) => {
                    const active = preset.id === value;
                    return (
                        <button
                            key={preset.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => { if (!active) { playClick(); onSelect(preset.id); } }}
                            className="rounded-xl border-2 px-3 py-2.5 text-left transition-colors hover:brightness-110"
                            style={{ ...fieldStyle(colors), borderColor: active ? colors.secondary : "transparent" }}
                        >
                            <span className="block text-sm font-medium">{t(preset.title)}</span>
                            <span className="mt-0.5 block text-xs" style={{ color: colors.onSurfaceVariant }}>{t(preset.desc)}</span>
                        </button>
                    );
                })}
            </div>
            {value === "custom" && (
                <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={saveDraft}
                    aria-label={t("java_args")}
                    placeholder={t("java_args_placeholder")}
                    className={`${fieldClass} w-full font-mono text-sm`}
                    style={fieldStyle(colors)}
                />
            )}
        </div>
    );
}

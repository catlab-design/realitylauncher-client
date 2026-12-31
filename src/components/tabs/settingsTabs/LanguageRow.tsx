import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { SettingsTabProps } from "./AccountTab";
import { useTranslation } from "../../../hooks/useTranslation";
import { useMotionPreset } from "../../../lib/motion";
import { playClick } from "../../../lib/sounds";
import { MaterialSymbol } from "../../ui/MaterialSymbol";
import { SettingsRow } from "./SettingsUI";

export function LanguageRow({ config, updateConfig, colors }: SettingsTabProps) {
    const { t } = useTranslation(config.language);
    const m = useMotionPreset();
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const languages = [
        { value: "th", label: t("language_thai") },
        { value: "en", label: t("language_english") },
    ] as const;
    const current = languages.find((lang) => lang.value === config.language) ?? languages[0];

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (!ref.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return (
        <SettingsRow
            title={t("language")}
            description={t("select_language")}
            colors={colors}
            icon={<i className="fa-solid fa-language text-lg"></i>}
        >
            <div ref={ref} className="relative w-44 text-[15px] font-medium" style={{ color: colors.onSurface }}>
                <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={open}
                    aria-label={`${t("language")}: ${current.label}`}
                    onClick={() => { playClick(); setOpen(!open); }}
                    className="w-full h-11 px-4 rounded-lg flex items-center justify-between transition hover:brightness-105"
                    style={{ backgroundColor: colors.surfaceContainerHighest }}
                >
                    {current.label}
                    <MaterialSymbol name="keyboard_arrow_down" className={`w-5 h-5 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
                <AnimatePresence>
                    {open && (
                        <motion.div
                            role="menu"
                            aria-label={t("language")}
                            variants={m.popover("bottom-end")}
                            {...m.states}
                            className="absolute inset-x-0 top-full mt-1 z-50 rounded-lg overflow-hidden"
                            style={{ backgroundColor: colors.surfaceContainerHighest }}
                        >
                            {languages.map((lang) => {
                                const selected = lang.value === current.value;
                                return (
                                    <button
                                        key={lang.value}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={selected}
                                        onClick={() => {
                                            playClick();
                                            setOpen(false);
                                            if (!selected) updateConfig({ language: lang.value });
                                        }}
                                        className={`w-full h-11 px-4 flex items-center justify-between ${selected ? "" : "hover:bg-black/5"}`}
                                        style={selected ? { backgroundColor: colors.secondary, color: "#111" } : undefined}
                                    >
                                        {lang.label}
                                        {selected && <MaterialSymbol name="check" />}
                                    </button>
                                );
                            })}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </SettingsRow>
    );
}

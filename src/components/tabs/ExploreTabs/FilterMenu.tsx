import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "../../../hooks/useTranslation";
import type { TranslationKey } from "../../../i18n/translations";
import { CATEGORIES, LOADERS, ENVIRONMENTS, MC_VERSIONS, SORT_OPTIONS } from "./filterOptions";
import { FilterPopoverItem } from "./FilterPopover";
import { SortIcon } from "./SortIcons";
import { playClick } from "../../../lib/sounds";
import { MaterialSymbol } from "../../ui/MaterialSymbol";
import { useMotionPreset } from "../../../lib/motion";

interface FilterMenuProps {
    colors: any;
    sortBy: string;
    mcVersionFilters: string[];
    loaderFilters: string[];
    categoryFilters: string[];
    environmentFilters: string[];
    onSortChange: (s: string) => void;
    onMcVersionFiltersChange: (v: string[]) => void;
    onLoaderFiltersChange: (l: string[]) => void;
    onCategoryFiltersChange: (c: string[]) => void;
    onEnvironmentFiltersChange: (e: string[]) => void;
    showCategoryFilter?: boolean;
    showEnvironmentFilter?: boolean;
    showLoaderFilter?: boolean;
    showVersionFilter?: boolean;
}

function SectionTitle({ colors, label }: { colors: any; label: string }) {
    return (
        <div
            className="px-1 pb-1.5 mb-1 text-[13px] font-medium border-b"
            style={{ color: colors.onSurfaceVariant, borderColor: colors.outline + "20" }}
        >
            {label}
        </div>
    );
}

function toggle<T>(arr: T[], v: T): T[] {
    return arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v];
}

export function FilterMenu({
    colors,
    sortBy,
    mcVersionFilters,
    loaderFilters,
    categoryFilters,
    environmentFilters,
    onSortChange,
    onMcVersionFiltersChange,
    onLoaderFiltersChange,
    onCategoryFiltersChange,
    onEnvironmentFiltersChange,
    showCategoryFilter = true,
    showEnvironmentFilter = true,
    showLoaderFilter = true,
    showVersionFilter = true,
}: FilterMenuProps) {
    const { t } = useTranslation();
    const m = useMotionPreset();
    const [open, setOpen] = useState(false);
    const [versionSearch, setVersionSearch] = useState("");
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onPointer = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onPointer);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onPointer);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    const filteredVersions = useMemo(() => {
        if (!versionSearch.trim()) return MC_VERSIONS;
        const q = versionSearch.trim();
        return MC_VERSIONS.filter(v => v.includes(q));
    }, [versionSearch]);

    const activeCount =
        (sortBy && sortBy !== "relevance" ? 1 : 0) +
        categoryFilters.length +
        loaderFilters.length +
        mcVersionFilters.length +
        environmentFilters.length;

    const clearAll = () => {
        playClick();
        onSortChange("relevance");
        onCategoryFiltersChange([]);
        onLoaderFiltersChange([]);
        onMcVersionFiltersChange([]);
        onEnvironmentFiltersChange([]);
    };

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                onClick={() => { playClick(); setOpen(o => !o); }}
                className="h-11 px-4 rounded-xl text-[15px] font-medium flex items-center gap-2 transition hover:brightness-105 active:scale-[0.98] relative"
                style={{
                    backgroundColor: colors.surfaceContainerHighest,
                    color: colors.onSurface,
                }}
                aria-expanded={open ? "true" : "false"}
                aria-haspopup="dialog"
            >
                <MaterialSymbol name="filter_alt" style={{ backgroundColor: colors.onSurfaceVariant }} />
                <span className="whitespace-nowrap">{t("filter" as TranslationKey)}</span>
                {activeCount > 0 && (
                    <span
                        className="text-xs font-bold px-1.5 py-0.5 rounded-md min-w-5 text-center"
                        style={{ backgroundColor: colors.secondary, color: "#000" }}
                    >
                        {activeCount}
                    </span>
                )}
                <MaterialSymbol name="keyboard_arrow_down" className={`w-5 h-5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} style={{ backgroundColor: colors.onSurfaceVariant }} />
            </button>

            <AnimatePresence>
                {open && (
                    <motion.div
                        key="filter-menu"
                        variants={m.popover("bottom-end")}
                        {...m.states}
                        className="absolute z-50 mt-2 right-0 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl overflow-hidden"
                        style={{
                            backgroundColor: colors.surface,
                            border: `1px solid ${colors.outline}55`,
                        }}
                    >
                        <div
                            className="px-4 py-2.5 flex items-center justify-between border-b"
                            style={{ borderColor: colors.outline + "30" }}
                        >
                            <span className="text-base font-semibold" style={{ color: colors.onSurface }}>
                                {t("filter" as TranslationKey)}
                            </span>
                            {activeCount > 0 && (
                                <button
                                    type="button"
                                    onClick={clearAll}
                                    className="text-xs font-bold px-2.5 py-1 rounded-md transition-colors hover:brightness-110"
                                    style={{ color: "#1a1a1a", backgroundColor: colors.secondary }}
                                >
                                    {t("clear_all_filters" as TranslationKey)}
                                </button>
                            )}
                        </div>

                        <div className="p-3 max-h-[65vh] overflow-y-auto">
                            <div className="mb-4">
                                <SectionTitle colors={colors} label={t("sort_by" as TranslationKey)} />
                                <div className="flex flex-col gap-0.5">
                                    {SORT_OPTIONS.map(opt => (
                                        <FilterPopoverItem
                                            key={opt.value}
                                            colors={colors}
                                            active={sortBy === opt.value}
                                            layoutId="explore-sort-pill"
                                            icon={<SortIcon value={opt.value} />}
                                            onClick={() => onSortChange(opt.value)}
                                        >
                                            {t(opt.labelKey as TranslationKey)}
                                        </FilterPopoverItem>
                                    ))}
                                </div>
                            </div>

                            {showCategoryFilter && (
                                <div className="mb-4">
                                    <SectionTitle colors={colors} label={t("category" as TranslationKey)} />
                                    <div className="flex flex-col gap-0.5">
                                        {CATEGORIES.map(cat => {
                                            const active = categoryFilters.includes(cat.id);
                                            return (
                                                <FilterPopoverItem
                                                    key={cat.id}
                                                    colors={colors}
                                                    active={active}
                                                    onClick={() => onCategoryFiltersChange(toggle(categoryFilters, cat.id))}
                                                    icon={<MaterialSymbol name={cat.icon} className="w-5 h-5 opacity-75" />}
                                                >
                                                    {t(`category.${cat.id}` as TranslationKey)}
                                                </FilterPopoverItem>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {showLoaderFilter && (
                                <div className="mb-4">
                                    <SectionTitle colors={colors} label={t("loader" as TranslationKey)} />
                                    <div className="flex flex-col gap-0.5">
                                        {LOADERS.map(loader => {
                                            const active = loaderFilters.includes(loader.id);
                                            return (
                                                <FilterPopoverItem
                                                    key={loader.id}
                                                    colors={colors}
                                                    active={active}
                                                    accent={loader.color}
                                                    onClick={() => onLoaderFiltersChange(toggle(loaderFilters, loader.id))}
                                                    icon={<img src={loader.svg} alt="" className="w-5 h-5 object-contain" />}
                                                >
                                                    {t(`loader.${loader.id}` as TranslationKey)}
                                                </FilterPopoverItem>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {showVersionFilter && (
                                <div className="mb-4">
                                    <SectionTitle colors={colors} label={t("game_version" as TranslationKey)} />
                                    <div className="relative mb-2">
                                        <input
                                            type="text"
                                            placeholder={t("search_versions_short" as TranslationKey)}
                                            value={versionSearch}
                                            onChange={(e) => setVersionSearch(e.target.value)}
                                            className="w-full px-3 py-2 pl-8 rounded-lg text-sm outline-none"
                                            style={{
                                                backgroundColor: colors.surfaceContainer,
                                                border: `1px solid ${colors.outline}30`,
                                                color: colors.onSurface,
                                            }}
                                        />
                                        <MaterialSymbol name="search" className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-40" style={{ backgroundColor: colors.onSurface }} />
                                    </div>
                                    <div className="flex flex-col gap-0.5 max-h-44 overflow-y-auto">
                                        {filteredVersions.map(v => {
                                            const active = mcVersionFilters.includes(v);
                                            return (
                                                <FilterPopoverItem
                                                    key={v}
                                                    colors={colors}
                                                    active={active}
                                                    onClick={() => onMcVersionFiltersChange(toggle(mcVersionFilters, v))}
                                                >
                                                    {v}
                                                </FilterPopoverItem>
                                            );
                                        })}
                                        {filteredVersions.length === 0 && (
                                            <p className="text-[11px] text-center py-2 opacity-50" style={{ color: colors.onSurfaceVariant }}>
                                                {t("no_results")}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            )}

                            {showEnvironmentFilter && (
                                <div>
                                    <SectionTitle colors={colors} label={t("environment" as TranslationKey)} />
                                    <div className="flex flex-col gap-0.5">
                                        {ENVIRONMENTS.map(env => {
                                            const active = environmentFilters.includes(env.id);
                                            return (
                                                <FilterPopoverItem
                                                    key={env.id}
                                                    colors={colors}
                                                    active={active}
                                                    onClick={() => onEnvironmentFiltersChange(toggle(environmentFilters, env.id))}
                                                    icon={<MaterialSymbol name={env.icon} className="w-5 h-5 opacity-75" />}
                                                >
                                                    {t(`environment.${env.id}` as TranslationKey)}
                                                </FilterPopoverItem>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

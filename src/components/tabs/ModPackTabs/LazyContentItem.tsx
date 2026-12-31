import { tint } from "../../../lib/utils";
import React, { useState, useEffect, useRef } from "react";
import { Icons } from "../../ui/Icons";
import { playClick } from "../../../lib/sounds";
import type { ContentItem, DatapackItem } from "./types";
import { formatSize, stableFileName } from "./helpers";
import { useTranslation } from "../../../hooks/useTranslation";

function cleanName(name: string = ""): string {
    return name.replace(/§[0-9a-fklmnor]/gi, "")
        .replace(/[\$\|]/g, " ")
        .replace(/[_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** Shared column template for the content table (header row in ContentList + each row). */
export const CONTENT_ROW_GRID =
    "grid grid-cols-[1.125rem_minmax(0,1fr)_12rem] md:grid-cols-[1.125rem_minmax(0,1.25fr)_minmax(0,1fr)_12rem] items-center gap-x-4";

interface LazyContentItemProps {
    item: ContentItem | DatapackItem;
    category: "resourcepack" | "shader" | "datapack";
    colors: any;
    onToggle: (filename: string, worldName?: string) => void;
    onDelete: (filename: string, worldName?: string) => void;
    index?: number;
    isLoading?: boolean;
    isSelected?: boolean;
    onToggleSelection?: (filename: string) => void;
    onOpenProjectDetail?: (item: ContentItem | DatapackItem) => void;
    onUpdate?: (item: ContentItem | DatapackItem) => void;
    isUpdating?: boolean;
    onSwitchVersion?: (item: ContentItem | DatapackItem) => void;
    /** null while it is being checked. */
    hasUpdate: boolean | null;
}

export function LazyContentItem({
    item,
    category,
    colors,
    onToggle,
    onDelete,
    index = 0,
    isLoading = false,
    isSelected = false,
    onToggleSelection,
    onOpenProjectDetail,
    onUpdate,
    isUpdating = false,
    onSwitchVersion,
    hasUpdate,
}: LazyContentItemProps) {
    const { t } = useTranslation();
    const [iconUrl, setIconUrl] = useState<string | null>(item.icon || null);
    const [isIconLoading, setIsIconLoading] = useState(false);
    const fetchAttempted = useRef(false);

    const isDatapack = category === "datapack";
    const currentItem = item as ContentItem & Partial<DatapackItem>;
    const canOpenProject = Boolean(onOpenProjectDetail);

    const handleOpenProject = () => {
        if (!onOpenProjectDetail) return;
        playClick();
        onOpenProjectDetail(item);
    };

    useEffect(() => {
        setIconUrl(item.icon || null);
    }, [item.icon, stableFileName(currentItem.filename)]);

    useEffect(() => {
        fetchAttempted.current = false;
    }, [stableFileName(currentItem.filename), currentItem.modrinthProjectId, currentItem.curseforgeProjectId]);

    
    useEffect(() => {
        if (fetchAttempted.current) return;

        if (!currentItem.modrinthProjectId && !currentItem.curseforgeProjectId) return;

        fetchAttempted.current = true;
        setIsIconLoading(true);

        const fetchIcon = async () => {
            try {
                if (currentItem.modrinthProjectId) {
                    const project = await (window.api as any)?.modrinthGetProject?.(currentItem.modrinthProjectId);
                    if (project?.icon_url || project?.iconUrl) {
                        setIconUrl(project.icon_url || project.iconUrl);
                        return;
                    }
                }

                if (currentItem.curseforgeProjectId) {
                    const result = await (window.api as any)?.curseforgeGetProject?.(currentItem.curseforgeProjectId);
                    const logo = result?.data?.logo?.url;
                    if (logo) {
                        setIconUrl(logo);
                        return;
                    }
                }
            } catch (err) {
                console.warn("Failed to fetch icon for", currentItem.name, err);
            } finally {
                setIsIconLoading(false);
            }
        };

        fetchIcon();
    }, [currentItem.modrinthProjectId, currentItem.curseforgeProjectId, stableFileName(currentItem.filename)]);

    return (
        <div
            role={canOpenProject ? "button" : undefined}
            tabIndex={canOpenProject ? 0 : undefined}
            onClick={handleOpenProject}
            onKeyDown={(e) => {
                if (!canOpenProject) return;
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleOpenProject();
                }
            }}
            className={`${CONTENT_ROW_GRID} min-h-21 px-3 py-2.5 rounded-xl transition-colors group bg-(--row-bg) hover:bg-(--row-hover) ${canOpenProject ? "cursor-pointer" : ""}`}
            style={{
                "--row-bg": isSelected ? tint(colors.secondary, "1f") : "transparent",
                "--row-hover": isSelected ? tint(colors.secondary, "29") : colors.surfaceContainer,
                "--btn-fg": colors.onSurfaceVariant,
                "--btn-hover-fg": colors.onSurface,
                "--btn-hover-bg": colors.surfaceContainerHighest,
            } as React.CSSProperties}
        >
            <div
                onClick={(e) => {
                    e.stopPropagation();
                    playClick();
                    onToggleSelection?.(currentItem.filename);
                }}
                className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer border-[1.5px] shrink-0 ${isSelected ? "" : "opacity-50 group-hover:opacity-100"}`}
                style={{
                    backgroundColor: isSelected ? colors.secondary : "transparent",
                    borderColor: isSelected ? colors.secondary : colors.onSurfaceVariant
                }}
            >
                {isSelected && <Icons.Check className="w-3.5 h-3.5" style={{ color: "#111" }} />}
            </div>

            <div className={`flex items-center gap-3 min-w-0 transition-opacity ${currentItem.enabled ? "" : "opacity-60"}`}>
                {iconUrl ? (
                    <img
                        src={iconUrl}
                        alt={cleanName(currentItem.name)}
                        className="w-14 h-14 rounded-xl object-contain shrink-0"
                    />
                ) : (
                    <div
                        className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: colors.surfaceContainerHighest }}
                    >
                        <Icons.Box className="w-5 h-5" style={{ color: colors.onSurfaceVariant }} />
                    </div>
                )}

                <div className="min-w-0 flex flex-col justify-center">
                    <p className="font-semibold text-lg leading-tight truncate" style={{ color: colors.onSurface }}>
                        {cleanName(currentItem.name)}
                    </p>
                    <p className="text-base truncate mt-0.5" style={{ color: colors.onSurfaceVariant }}>
                        {isDatapack && currentItem.worldName && `${currentItem.worldName} - `}
                        {formatSize(currentItem.size)}
                    </p>
                </div>
            </div>

            <div className={`min-w-0 hidden md:flex flex-col justify-center transition-opacity ${currentItem.enabled ? "" : "opacity-60"}`}>
                <p className="text-base font-medium truncate" style={{ color: colors.onSurface }}>
                    {currentItem.version ? `v${String(currentItem.version).replace(/^v/i, "")}` : "—"}
                </p>
                <p className="text-base truncate mt-0.5" style={{ color: colors.onSurfaceVariant }}>
                    {currentItem.filename}
                </p>
            </div>

            <div className="flex items-center justify-end gap-1 shrink-0">

                <button
                    onClick={(e) => { e.stopPropagation(); playClick(); onToggle(currentItem.filename, isDatapack ? currentItem.worldName : undefined); }}
                    className="relative w-12 h-7 mr-1.5 rounded-md transition-colors shrink-0"
                    style={{ backgroundColor: currentItem.enabled ? colors.secondary : colors.surfaceContainerHighest }}
                    title={currentItem.enabled ? t('disable') : t('enable')}
                >
                    <div
                        className="absolute top-1 w-5 h-5 rounded bg-white transition-all"
                        style={{ left: currentItem.enabled ? "calc(100% - 24px)" : "4px" }}
                    />
                </button>

                {/* Update OR Switch version (mutually exclusive based on hasUpdate).
                    Placeholder while checking to prevent Switch-to-Update flash. */}
                {(() => {
                    const hasProjectRef = Boolean(currentItem.modrinthProjectId || currentItem.curseforgeProjectId);
                    const stillChecking =
                        hasProjectRef &&
                        hasUpdate === null &&
                        Boolean((currentItem.version || "").trim() || (currentItem.installedVersionId || "").trim());
                    if (stillChecking) {
                        return <div className="w-10 h-10 shrink-0" aria-hidden="true" />;
                    }
                    if (onUpdate && hasUpdate === true) {
                        const handleUpdateClick = (e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            playClick();
                            if (onSwitchVersion) {
                                onSwitchVersion(item);
                                return;
                            }
                            onUpdate(item);
                        };
                        return (
                            <button
                                onClick={handleUpdateClick}
                                disabled={isUpdating && !onSwitchVersion}
                                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors hover:bg-green-500/15 shrink-0 disabled:opacity-50"
                                style={{ color: "#22c55e" }}
                                title={t('update_to_latest' as any) || "Update to latest"}
                                type="button"
                            >
                                <i className="fa-solid fa-arrow-up text-base"></i>
                            </button>
                        );
                    }
                    if (onSwitchVersion) {
                        return (
                            <button
                                onClick={(e) => { e.stopPropagation(); playClick(); onSwitchVersion(item); }}
                                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 text-(--btn-fg) hover:text-(--btn-hover-fg) hover:bg-(--btn-hover-bg)"
                                title={t('switch_version_title' as any) || 'Switch version'}
                                type="button"
                            >
                                <i className="fa-solid fa-right-left text-base"></i>
                            </button>
                        );
                    }
                    return null;
                })()}

                <button
                    onClick={(e) => { e.stopPropagation(); playClick(); onDelete(currentItem.filename, isDatapack ? currentItem.worldName : undefined); }}
                    className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 text-(--btn-fg) hover:text-red-500 hover:bg-red-500/10"
                    title={t('delete')}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        <line x1="10" y1="11" x2="10" y2="17"></line>
                        <line x1="14" y1="11" x2="14" y2="17"></line>
                    </svg>
                </button>
                
                <button
                    onClick={(e) => e.stopPropagation()}
                    className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 text-(--btn-fg) hover:text-(--btn-hover-fg) hover:bg-(--btn-hover-bg)"
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                        <circle cx="12" cy="12" r="1"></circle>
                        <circle cx="12" cy="5" r="1"></circle>
                        <circle cx="12" cy="19" r="1"></circle>
                    </svg>
                </button>
            </div>
        </div>
    );
}

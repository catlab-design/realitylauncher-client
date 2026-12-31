import { tint } from "../../../lib/utils";
import React from "react";
import { Icons } from "../../ui/Icons";
import { playClick } from "../../../lib/sounds";
import { useTranslation } from "../../../hooks/useTranslation";



/** Shared column template for the mods table (header row in ModsList + each row). */
export const MOD_ROW_GRID =
    "grid grid-cols-[1.125rem_minmax(0,1fr)_12rem] md:grid-cols-[1.125rem_minmax(0,1.25fr)_minmax(0,1fr)_12rem] items-center gap-x-4";
/** Same as MOD_ROW_GRID but with room for the lock toggle (server-managed instances). */
export const MOD_ROW_GRID_LOCK =
    "grid grid-cols-[1.125rem_minmax(0,1fr)_15rem] md:grid-cols-[1.125rem_minmax(0,1.25fr)_minmax(0,1fr)_15rem] items-center gap-x-4";

export interface ModInfo {
    filename: string;
    name: string;
    displayName: string;
    author: string;
    description: string;
    icon: string | null;
    enabled: boolean;
    size: number;
    modifiedAt: string;
    version?: string;
    modrinthProjectId?: string;
    curseforgeProjectId?: string;
    installedVersionId?: string;
}

export interface LazyModItemProps {
    mod: ModInfo;
    instanceId: string;
    colors: any;
    formatSize: (bytes: number) => string;
    onToggle: (filename: string) => void;
    onDelete: (filename: string) => void;
    isLocked?: boolean;
    onToggleLock?: (filename: string) => void;
    isServerManaged?: boolean;
    index?: number;
    isSelected?: boolean;
    onToggleSelection?: (filename: string) => void;
    onOpenProjectDetail?: (mod: ModInfo) => void;
    onUpdate?: (mod: ModInfo) => void;
    isUpdating?: boolean;
    onSwitchVersion?: (mod: ModInfo) => void;
    /** null while it is being checked. */
    hasUpdate: boolean | null;
}

export function LazyModItem({
    mod,
    instanceId,
    colors,
    formatSize,
    onToggle,
    onDelete,
    isLocked,
    onToggleLock,
    isServerManaged,
    index = 0,
    isSelected = false,
    onToggleSelection,
    onOpenProjectDetail,
    onUpdate,
    isUpdating = false,
    onSwitchVersion,
    hasUpdate,
}: LazyModItemProps) {
    const { t } = useTranslation();
    

    
    if (!mod) return null;

    
    const displayName = mod.displayName || mod.name;
    const author = mod.author || "";
    const icon = mod.icon;
    const canOpenProject = Boolean(onOpenProjectDetail);

    const handleOpenProject = () => {
        if (!onOpenProjectDetail) return;
        playClick();
        onOpenProjectDetail(mod);
    };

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
            className={`${onToggleLock ? MOD_ROW_GRID_LOCK : MOD_ROW_GRID} min-h-21 px-3 py-2.5 rounded-xl transition-colors group bg-(--row-bg) hover:bg-(--row-hover) ${canOpenProject ? "cursor-pointer" : ""}`}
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
                    onToggleSelection?.(mod.filename);
                }}
                className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer border-[1.5px] ${isSelected ? "" : "opacity-50 group-hover:opacity-100"}`}
                style={{
                    backgroundColor: isSelected ? colors.secondary : "transparent",
                    borderColor: isSelected ? colors.secondary : colors.onSurfaceVariant
                }}
            >
                {isSelected && <Icons.Check className="w-3.5 h-3.5" style={{ color: "#111" }} />}
            </div>

            <div className={`flex items-center gap-3 min-w-0 transition-opacity ${mod.enabled ? "" : "opacity-60"}`}>
                {icon ? (
                    <img
                        src={icon}
                        alt={displayName}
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

                <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <p className="font-semibold text-lg leading-tight truncate" style={{ color: colors.onSurface }}>
                            {displayName}
                        </p>
                        {isLocked && (
                            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-sm font-semibold shrink-0" style={{ backgroundColor: `${tint(colors.secondary, "20")}`, color: colors.secondary }}>
                                {Icons?.Lock && <Icons.Lock className="w-3.5 h-3.5" />}
                                {t('locked_badge' as any) || 'LOCKED'}
                            </div>
                        )}
                    </div>
                    <p className="text-base truncate mt-0.5" style={{ color: colors.onSurfaceVariant }}>
                        {author ? `by ${author}` : formatSize(mod.size)}
                    </p>
                </div>
            </div>

            <div className={`min-w-0 hidden md:block transition-opacity ${mod.enabled ? "" : "opacity-60"}`}>
                <p className="text-base font-medium truncate" style={{ color: colors.onSurface }}>
                    {mod.version ? `v${mod.version}` : "—"}
                </p>
                <p className="text-base truncate mt-0.5" style={{ color: colors.onSurfaceVariant }}>
                    {mod.filename}
                </p>
            </div>

            <div className="flex items-center justify-end gap-1 shrink-0">

                <button
                    onClick={(e) => { e.stopPropagation(); playClick(); onToggle(mod.filename); }}
                    className="relative w-12 h-7 mr-1.5 rounded-md transition-colors shrink-0"
                    style={{ backgroundColor: mod.enabled ? colors.secondary : colors.surfaceContainerHighest }}
                    title={mod.enabled ? t("disable") : t("enable")}
                >
                    <div
                        className="absolute top-1 w-5 h-5 rounded bg-white transition-all"
                        style={{ left: mod.enabled ? "calc(100% - 24px)" : "4px" }}
                    />
                </button>

                {/* Update OR Switch version (mutually exclusive based on hasUpdate).
                    While hasUpdate is being computed (only when a project ID exists), render
                    an invisible placeholder so the row doesn't flash Switch→Update. */}
                {(() => {
                    const hasProjectRef = Boolean(mod.modrinthProjectId || mod.curseforgeProjectId);
                    const stillChecking =
                        hasProjectRef &&
                        hasUpdate === null &&
                        Boolean((mod.version || "").trim() || (mod.installedVersionId || "").trim());
                    if (stillChecking) {
                        return <div className="w-10 h-10 shrink-0" aria-hidden="true" />;
                    }
                    if (onUpdate && hasUpdate === true) {
                        const handleUpdateClick = (e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            playClick();
                            if (onSwitchVersion) {
                                onSwitchVersion(mod);
                                return;
                            }
                            onUpdate(mod);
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
                                onClick={(e) => { e.stopPropagation(); playClick(); onSwitchVersion(mod); }}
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
                    onClick={(e) => { e.stopPropagation(); playClick(); onDelete(mod.filename); }}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 text-(--btn-fg) ${isLocked ? "" : "hover:text-red-500 hover:bg-red-500/10"}`}
                    style={{ opacity: isLocked ? 0.5 : 1, cursor: isLocked ? "not-allowed" : "pointer" }}
                    disabled={isLocked}
                    title={isLocked ? t("cannot_delete_locked") : t("delete_mod")}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        <line x1="10" y1="11" x2="10" y2="17"></line>
                        <line x1="14" y1="11" x2="14" y2="17"></line>
                    </svg>
                </button>

                <button onClick={(e) => e.stopPropagation()} className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 text-(--btn-fg) hover:text-(--btn-hover-fg) hover:bg-(--btn-hover-bg)">
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                        <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"></path>
                    </svg>
                </button>

                {onToggleLock && (
                    <button
                        onClick={(e) => { e.stopPropagation(); playClick(); onToggleLock(mod.filename); }}
                        className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors shrink-0 hover:brightness-110"
                        style={{
                            color: isLocked ? colors.secondary : colors.onSurfaceVariant,
                            backgroundColor: isLocked ? tint(colors.secondary, "20") : "transparent"
                        }}
                        title={isLocked ? t("unlock_sync_hint") : t("lock_sync_hint")}
                    >
                        {isLocked ? (Icons?.Lock ? <Icons.Lock className="w-5 h-5" /> : "L") : (Icons?.Unlock ? <Icons.Unlock className="w-5 h-5" /> : "U")}
                    </button>
                )}
            </div>
        </div>
    );
}

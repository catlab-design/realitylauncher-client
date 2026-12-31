import { tint } from "../../../lib/utils";
import React, { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { getSafeExternalUrl } from "../../../lib/externalUrl";
import { Icons } from "../../ui/Icons";
import { motion } from "framer-motion";
import { Portal } from "../../ui/Portal";
import { useMotionPreset } from "../../../lib/motion";
import { playClick } from "../../../lib/sounds";
import { useTranslation } from "../../../hooks/useTranslation";

export type VersionSwitcherSource = "modrinth" | "curseforge";

export interface VersionEntry {
    id: string;
    versionNumber: string;
    versionType: "release" | "beta" | "alpha" | "unknown";
    gameVersions: string[];
    loaders: string[];
    datePublished?: string;
    changelog?: string;
}

interface VersionSwitcherModalProps {
    colors: any;
    title: string;
    iconUrl?: string | null;
    currentVersion?: string;
    currentVersionId?: string;
    instanceMcVersion?: string;
    instanceLoader?: string;
    contentType: "mod" | "resourcepack" | "shader" | "datapack";
    projectId: string;
    source: VersionSwitcherSource;
    isInstalling?: boolean;
    onClose: () => void;
    onSwitch: (entry: VersionEntry) => void;
}

const TYPE_COLOR: Record<VersionEntry["versionType"], string> = {
    release: "#22c55e",
    beta: "#f59e0b",
    alpha: "#ef4444",
    unknown: "#9ca3af",
};

function formatDate(iso?: string): string {
    if (!iso) return "";
    try {
        return new Date(iso).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    } catch {
        return "";
    }
}

function normalizeModrinthVersion(raw: any): VersionEntry {
    const typeRaw = String(raw?.version_type || "release").toLowerCase();
    const versionType: VersionEntry["versionType"] = ["release", "beta", "alpha"].includes(typeRaw)
        ? (typeRaw as VersionEntry["versionType"])
        : "unknown";
    return {
        id: String(raw?.id),
        versionNumber: String(raw?.version_number || raw?.name || raw?.id || ""),
        versionType,
        gameVersions: raw?.game_versions || [],
        loaders: (raw?.loaders || []).map((l: string) => l.toLowerCase()),
        datePublished: raw?.date_published,
        changelog: raw?.changelog,
    };
}

function normalizeCurseforgeFile(raw: any): VersionEntry {
    
    const map: Record<number, VersionEntry["versionType"]> = {
        1: "release",
        2: "beta",
        3: "alpha",
    };
    const versionType = map[raw?.releaseType] || "unknown";
    return {
        id: String(raw?.id),
        versionNumber: String(raw?.displayName || raw?.fileName || raw?.id || ""),
        versionType,
        gameVersions: (raw?.gameVersions || []).filter((v: string) => /^\d/.test(v)),
        loaders: (raw?.gameVersions || [])
            .filter((v: string) => !/^\d/.test(v))
            .map((l: string) => l.toLowerCase()),
        datePublished: raw?.fileDate,
        changelog: undefined,
    };
}

export function VersionSwitcherModal({
    colors,
    title,
    iconUrl,
    currentVersion,
    currentVersionId,
    instanceMcVersion,
    instanceLoader,
    contentType,
    projectId,
    source,
    isInstalling = false,
    onClose,
    onSwitch,
}: VersionSwitcherModalProps) {
    const { t } = useTranslation();
    const m = useMotionPreset();
    const [versions, setVersions] = useState<VersionEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [showIncompatible, setShowIncompatible] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                if (source === "modrinth") {
                    const raw = await (window.api as any)?.modrinthGetVersions?.(projectId);
                    if (cancelled) return;
                    if (Array.isArray(raw)) {
                        setVersions(raw.map(normalizeModrinthVersion));
                    } else {
                        setVersions([]);
                    }
                } else {
                    const raw = await (window.api as any)?.curseforgeGetFiles?.(projectId, instanceMcVersion);
                    if (cancelled) return;
                    const list = raw?.data || raw || [];
                    if (Array.isArray(list)) {
                        setVersions(list.map(normalizeCurseforgeFile));
                    } else {
                        setVersions([]);
                    }
                }
            } catch (err: any) {
                if (!cancelled) setError(err?.message || String(err));
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, [projectId, source, instanceMcVersion]);

    const loader = instanceLoader?.toLowerCase();
    const needsLoaderCheck = contentType === "mod" && loader && loader !== "vanilla";

    const isCompatible = (v: VersionEntry): boolean => {
        const gvOk = !instanceMcVersion || v.gameVersions.includes(instanceMcVersion);
        const loaderOk = !needsLoaderCheck || v.loaders.length === 0 || v.loaders.includes(loader!);
        return gvOk && loaderOk;
    };

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return versions.filter((v) => {
            if (!showIncompatible && !isCompatible(v)) return false;
            if (!q) return true;
            return (
                v.versionNumber.toLowerCase().includes(q) ||
                v.gameVersions.some((gv) => gv.toLowerCase().includes(q))
            );
        });
    }, [versions, search, showIncompatible, instanceMcVersion, loader]);

    const latestCompatibleId = useMemo(() => {
        return versions.find((version) => isCompatible(version))?.id || null;
    }, [versions, instanceMcVersion, loader]);

    const isCurrentVersion = (v: VersionEntry): boolean => Boolean(
        (currentVersionId && v.id === currentVersionId) ||
        (currentVersion && v.versionNumber.trim() === currentVersion.trim()),
    );

    // The right pane always shows a version: the picked one, else the newest compatible one.
    const shown =
        filtered.find((v) => v.id === selectedId) ??
        filtered.find((v) => v.id === latestCompatibleId) ??
        filtered[0] ??
        null;
    const shownIsCurrent = Boolean(shown && isCurrentVersion(shown));

    const handleConfirm = () => {
        if (!shown || shownIsCurrent) return;
        playClick();
        onSwitch(shown);
    };

    const badge = (label: string, background: string, color: string) => (
        <span className="text-xs font-bold px-1.5 py-0.5 rounded shrink-0" style={{ backgroundColor: background, color }}>
            {label}
        </span>
    );
    const badges = (v: VersionEntry) => (
        <>
            {isCurrentVersion(v) && badge(t("current_version_badge"), colors.secondary, "#1a1a1a")}
            {latestCompatibleId === v.id && badge(t("latest_version_badge"), "#22c55e20", "#16a34a")}
            {!isCompatible(v) && badge(t("incompatible_badge"), "#ef444420", "#ef4444")}
        </>
    );
    const divider = `1px solid ${tint(colors.outline, "30")}`;

    return (
        <Portal>
            <motion.div
                variants={m.modal.backdrop}
                {...m.states}
                className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
                style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
                onClick={onClose}
            >
                <motion.div
                    variants={m.modal.panel}
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-4xl h-[85vh] rounded-2xl flex flex-col overflow-hidden"
                    style={{ backgroundColor: colors.surface }}
                >
                    <div className="flex items-center gap-4 px-6 py-4" style={{ borderBottom: divider }}>
                        <div
                            className="w-12 h-12 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                            style={{ backgroundColor: colors.surfaceContainerHighest }}
                        >
                            {iconUrl ? (
                                <img src={iconUrl} alt={title} className="w-full h-full object-cover" />
                            ) : (
                                <Icons.Box className="w-6 h-6" style={{ color: colors.onSurfaceVariant }} />
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <h2 className="text-xl font-bold truncate" style={{ color: colors.onSurface }}>
                                {title}
                            </h2>
                            <div className="text-sm" style={{ color: colors.onSurfaceVariant }}>
                                {t("switch_version_title")}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-10 h-10 rounded-xl flex items-center justify-center pressable hover:bg-black/5"
                            style={{ color: colors.onSurface }}
                            title={t("cancel")}
                        >
                            <Icons.Close className="w-5 h-5" />
                        </button>
                    </div>

                    <div className="flex-1 min-h-0 flex">
                        <div className="w-72 shrink-0 flex flex-col min-h-0" style={{ borderRight: divider }}>
                            <div className="p-3">
                                <div
                                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
                                    style={{ backgroundColor: colors.surfaceContainer }}
                                >
                                    <i className="fa-solid fa-search text-sm shrink-0" style={{ color: colors.onSurfaceVariant }} />
                                    <input
                                        type="text"
                                        placeholder={t("search_version_placeholder")}
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        className="bg-transparent outline-none text-sm w-full min-w-0"
                                        style={{ color: colors.onSurface }}
                                    />
                                </div>
                            </div>

                            <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1">
                                {filtered.map((v) => {
                                    const active = shown?.id === v.id;
                                    return (
                                        <button
                                            type="button"
                                            key={v.id}
                                            onClick={() => { playClick(); setSelectedId(v.id); }}
                                            aria-pressed={active}
                                            className="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl pressable"
                                            style={{ backgroundColor: active ? colors.surfaceContainerHighest : "transparent" }}
                                        >
                                            <span
                                                className="w-2.5 h-2.5 shrink-0"
                                                style={{ backgroundColor: TYPE_COLOR[v.versionType], borderRadius: 2 }}
                                                title={v.versionType}
                                            />
                                            <span className="flex-1 min-w-0 truncate text-base font-bold" style={{ color: colors.onSurface }}>
                                                {v.versionNumber}
                                            </span>
                                            {badges(v)}
                                        </button>
                                    );
                                })}
                            </div>

                            <label
                                className="flex items-center gap-3 px-5 py-3 cursor-pointer text-sm"
                                style={{ borderTop: divider, color: colors.onSurface }}
                                title={t("show_incompatible_hint")}
                            >
                                <input
                                    type="checkbox"
                                    checked={showIncompatible}
                                    onChange={() => { playClick(); setShowIncompatible((v) => !v); }}
                                    className="w-4 h-4"
                                    style={{ accentColor: colors.secondary }}
                                />
                                {t("show_incompatible")}
                            </label>
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col min-h-0">
                            {loading ? (
                                <div className="flex-1 flex flex-col items-center justify-center gap-3" style={{ color: colors.onSurfaceVariant }}>
                                    <div className="w-8 h-8 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                    <p className="text-sm">{t("loading")}</p>
                                </div>
                            ) : error || !shown ? (
                                <div className="flex-1 flex items-center justify-center p-8 text-center text-base" style={{ color: error ? "#ef4444" : colors.onSurfaceVariant }}>
                                    {error || t("no_versions_found" as any)}
                                </div>
                            ) : (
                                <>
                                    <div className="px-6 pt-5 pb-4">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <h3 className="text-2xl font-bold truncate" style={{ color: colors.onSurface }}>
                                                {shown.versionNumber}
                                            </h3>
                                            {badges(shown)}
                                        </div>
                                        <p className="text-sm mt-1 capitalize" style={{ color: colors.onSurfaceVariant }}>
                                            {[
                                                shown.versionType,
                                                shown.gameVersions.length > 0 &&
                                                    `MC ${shown.gameVersions.slice(0, 3).join(", ")}${shown.gameVersions.length > 3 ? "..." : ""}`,
                                                shown.loaders.join(", "),
                                                formatDate(shown.datePublished),
                                            ].filter(Boolean).join(" \u2022 ")}
                                        </p>
                                    </div>

                                    <div className="flex-1 overflow-y-auto px-6 py-4 break-words" style={{ borderTop: divider }}>
                                        <h4 className="text-base font-bold mb-2" style={{ color: colors.onSurface }}>
                                            {t("version_changes")}
                                        </h4>
                                        {shown.changelog?.trim() ? (
                                            <div
                                                className="text-sm leading-6 space-y-2 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:underline [&_img]:max-w-full [&_pre]:overflow-x-auto"
                                                style={{ color: colors.onSurfaceVariant }}
                                            >
                                                <ReactMarkdown
                                                    components={{
                                                        a: ({ node, href, children, ...props }: any) => (
                                                            <a
                                                                {...props}
                                                                href={href || "#"}
                                                                onClick={(e) => {
                                                                    e.preventDefault();
                                                                    if (getSafeExternalUrl(href)) (window as any).api?.openExternal?.(href);
                                                                }}
                                                            >
                                                                {children}
                                                            </a>
                                                        ),
                                                    }}
                                                >
                                                    {shown.changelog}
                                                </ReactMarkdown>
                                            </div>
                                        ) : (
                                            <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>
                                                {t("version_no_changelog")}
                                            </p>
                                        )}
                                    </div>
                                </>
                            )}

                            <div className="px-6 py-4" style={{ borderTop: divider }}>
                                <div className="flex items-center gap-2 text-sm mb-3" style={{ color: "#d97706" }}>
                                    <i className="fa-solid fa-triangle-exclamation shrink-0" />
                                    <span>{t("switch_version_warning")}</span>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-sm font-semibold truncate" style={{ color: colors.onSurface }}>
                                        {shown && !shownIsCurrent && currentVersion
                                            ? `${currentVersion} \u2192 ${shown.versionNumber}`
                                            : ""}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleConfirm}
                                        disabled={!shown || shownIsCurrent || isInstalling}
                                        className="h-11 px-6 shrink-0 rounded-xl text-base font-bold flex items-center gap-2 pressable disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-110"
                                        style={{ backgroundColor: colors.secondary, color: "#1a1a1a" }}
                                    >
                                        {isInstalling ? (
                                            <>
                                                <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                {t("installing")}
                                            </>
                                        ) : (
                                            <>
                                                <i className="fa-solid fa-right-left" />
                                                {shownIsCurrent ? t("current_version_badge") : t("switch_to_version")}
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </motion.div>
        </Portal>
    );
}

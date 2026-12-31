import React, { useState, useEffect, useCallback, useMemo } from "react";
import { apiUrl } from "../../lib/apiBase";
import { motion, AnimatePresence } from "framer-motion";
import appBanner from "../../assets/banner.png";
import { useMotionPreset } from "../../lib/motion";
import { type AuthSession, type NewsItem, type Server, type GameInstance } from "../../types/launcher";
import { Icons } from "../ui/Icons";
import { useTranslation } from "../../hooks/useTranslation";
import SimpleMarkdown from "../ui/SimpleMarkdown";
import { formatPlayTime, getLoaderLabel } from "./ModPackTabs/helpers";
import { ServersNow, type ServerEntry } from "./home/ServersNow";
import { useUiStore } from "../../store/uiStore";

interface Newsletter {
    id: string;
    subject: string;
    content: string;
    imageUrl: string | null;
    displayOrder: number;
    createdAt: string;
    sentAt: string | null;
    tag?: string;
}

interface HomeProps {
    session: AuthSession | null;
    news: NewsItem[];
    servers: Server[];
    selectedServer: Server | null;
    setSelectedServer: (server: Server) => void;
    setSelectedInstance?: (instance: GameInstance) => void;
    colors: any;
    setActiveTab?: (tab: string) => void;
    language: string;
}

// Joined server list survives tab switches so the section paints on the first frame.
let _joinedServersCache: Server[] | null = null;

const INSTANCES_CACHE_KEY = "launcher-home-instances-v2";
const NEWSLETTER_CACHE_KEY = "launcher-newsletters-v1";
const NEWSLETTER_CACHE_TTL_MS = 5 * 60 * 1000;

/** Last saved news list (any age) so the hero paints instantly; refreshed in the background when stale. */
function readNewsCache(): { timestamp: number; newsletters: Newsletter[] } | null {
    try {
        const cached = JSON.parse(localStorage.getItem(NEWSLETTER_CACHE_KEY) || "null");
        return cached?.timestamp && Array.isArray(cached.newsletters) ? cached : null;
    } catch {
        return null;
    }
}

const preloadedNewsImages = new Set<string>();
function preloadNewsImages(list: Newsletter[]) {
    for (const n of list.slice(0, NEWS_COUNT)) {
        const url = n.imageUrl;
        if (!url || preloadedNewsImages.has(url)) continue;
        preloadedNewsImages.add(url);
        const img = new Image();
        img.decoding = "async";
        img.src = url;
    }
}
const NEWS_COUNT = 5;
const HERO_HEIGHT = "h-[clamp(20rem,48vh,27rem)]";

/** "today", "yesterday", "3 days ago" in the UI language. */
function daysAgo(date: string, locale: string): string {
    const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((midnight(new Date(date)) - midnight(new Date())) / 86_400_000);
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");
}

const byLastPlayed = (a: GameInstance, b: GameInstance) =>
    new Date(b.lastPlayedAt || 0).getTime() - new Date(a.lastPlayedAt || 0).getTime();

function stripMarkdown(md: string): string {
    return md
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[#>*_`~]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** One pack in the library grid: icon, name, version and a square action button. */
function LibraryRow({ banner, icon, name, meta, actionLabel, actionIcon, primary, onOpen, onAction, colors }: {
    banner?: string;
    icon?: string;
    name: string;
    meta: React.ReactNode;
    actionLabel: string;
    actionIcon: React.ReactNode;
    primary: boolean;
    onOpen: () => void;
    onAction: () => void;
    colors: any;
}) {
    return (
        <div
            onClick={onOpen}
            className="relative flex h-28 cursor-pointer items-center gap-3 overflow-hidden rounded-sm p-3 transition-[filter] hover:brightness-110"
            style={{ backgroundColor: colors.surfaceContainer }}
        >
            {/* Same art as the Library cards, darkened so the white text reads on any picture. */}
            <img src={banner || appBanner} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
            <span aria-hidden="true" className="absolute inset-0 bg-linear-to-r from-black/85 via-black/55 to-black/25" />
            {icon ? (
                <img src={icon} alt="" draggable={false} className="relative h-13 w-13 shrink-0 rounded-sm object-contain" />
            ) : (
                <span className="relative flex h-13 w-13 shrink-0 items-center justify-center rounded-sm" style={{ backgroundColor: colors.surfaceContainerHighest, color: colors.onSurfaceVariant }}>
                    <Icons.Box className="h-6 w-6" />
                </span>
            )}
            <span className="relative min-w-0 flex-1 text-white">
                <span className="block truncate text-base font-medium">{name}</span>
                <span className="block truncate text-[13px] text-white/75">{meta}</span>
            </span>
            <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onAction(); }}
                title={actionLabel}
                aria-label={actionLabel}
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-sm transition-[filter] hover:brightness-105"
                style={primary ? { backgroundColor: colors.secondary, color: "#111" } : { backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface }}
            >
                {actionIcon}
            </button>
        </div>
    );
}

export function Home({ session, setSelectedServer, setSelectedInstance, colors, setActiveTab, language }: HomeProps) {
    const { t } = useTranslation(language as any);
    const m = useMotionPreset();
    const setPendingLaunchId = useUiStore((state) => state.setPendingLaunchId);
    const openModal = useUiStore((state) => state.openModal);
    const locale = language === "th" ? "th-TH" : "en-US";

    const [newsletters, setNewsletters] = useState<Newsletter[]>(() => readNewsCache()?.newsletters ?? []);
    const [newsletterLoading, setNewsletterLoading] = useState(() => !readNewsCache());
    const [selectedNews, setSelectedNews] = useState<Newsletter | null>(null);
    const [loader, setLoader] = useState<string>("all");

    // All instances (cached so the page paints on the first frame).
    const [instances, setInstances] = useState<GameInstance[]>(() => {
        try {
            const parsed = JSON.parse(localStorage.getItem(INSTANCES_CACHE_KEY) || "[]");
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });
    const [instancesLoaded, setInstancesLoaded] = useState(instances.length > 0);

    const fetchNewsletters = useCallback(async (force = false) => {
        const cached = readNewsCache();
        if (cached) {
            // Show the saved list right away (no skeleton); only refetch when it's stale.
            setNewsletters(cached.newsletters);
            setNewsletterLoading(false);
            preloadNewsImages(cached.newsletters);
            if (!force && Date.now() - cached.timestamp < NEWSLETTER_CACHE_TTL_MS) return;
        }
        try {
            const res = await fetch(apiUrl("/newsletter/list"));
            if (res.ok) {
                const list = (await res.json()).newsletters || [];
                preloadNewsImages(list);
                setNewsletters(list);
                try {
                    localStorage.setItem(NEWSLETTER_CACHE_KEY, JSON.stringify({ timestamp: Date.now(), newsletters: list }));
                } catch { /* storage full: the in-memory list still works */ }
            }
        } catch {
        } finally {
            setNewsletterLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchNewsletters();
        const interval = setInterval(() => fetchNewsletters(true), 300000);
        return () => clearInterval(interval);
    }, [fetchNewsletters]);

    useEffect(() => {
        const load = async () => {
            try {
                const list = await window.api?.instancesList?.();
                if (list) {
                    setInstances(list);
                    try {
                        localStorage.setItem(INSTANCES_CACHE_KEY, JSON.stringify(list));
                    } catch {
                    }
                }
            } catch {
            } finally {
                setInstancesLoaded(true);
            }
        };
        load();
        window.addEventListener("focus", load);
        return () => window.removeEventListener("focus", load);
    }, []);

    const openInstance = (instance: GameInstance) => {
        setSelectedInstance?.(instance);
        setActiveTab?.("modpack");
    };
    // Launching goes through the Modpack tab's normal flow (account switch, Java, progress).
    const playInstance = (instance: GameInstance) => {
        setSelectedInstance?.(instance);
        setPendingLaunchId(instance.id);
        setActiveTab?.("modpack");
    };

    const [joinedServers, setJoinedServers] = useState<Server[]>(_joinedServersCache ?? []);
    const [loadingServers, setLoadingServers] = useState(false);
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            if (_joinedServersCache === null) setLoadingServers(true);
            try {
                const result = await (window.api as any)?.instancesGetJoinedServers?.();
                if (!cancelled && result?.ok && result.data) {
                    const merged: Server[] = [...(result.data.owned || []), ...(result.data.member || [])];
                    const unique = merged.filter((v, i, all) => all.findIndex((x) => x.id === v.id) === i);
                    _joinedServersCache = unique;
                    setJoinedServers(unique);
                }
            } catch {
            } finally {
                if (!cancelled) setLoadingServers(false);
            }
        };
        load();
        window.addEventListener("focus", load);
        return () => { cancelled = true; window.removeEventListener("focus", load); };
    }, [session?.username]);

    const serverInstanceByCloudId = useMemo(() => {
        const map = new Map<string, GameInstance>();
        for (const instance of instances) if (instance.cloudId) map.set(instance.cloudId, instance);
        return map;
    }, [instances]);

    const setPendingInstallServerId = useUiStore((state) => state.setPendingInstallServerId);
    const setPendingServerDetailId = useUiStore((state) => state.setPendingServerDetailId);
    // A server pack opens that server's page (same one as in the Servers tab).
    const openServerDetail = (server: Server) => {
        setPendingServerDetailId(server.id);
        setSelectedServer(server);
        setActiveTab?.("servers");
    };
    const installServerPack = (server: Server) => {
        setPendingInstallServerId(server.storagePath || server.id);
        setActiveTab?.("modpack");
    };

    // Server packs sit in the same grid; with a loader filter on, only installed packs of that loader stay.
    const serverPacks = useMemo(
        () => joinedServers
            .map((server) => ({ server, installed: serverInstanceByCloudId.get(server.id) }))
            .filter(({ installed }) => loader === "all" || installed?.loader === loader),
        [joinedServers, serverInstanceByCloudId, loader],
    );

    const serverEntries = useMemo<ServerEntry[]>(
        () => joinedServers.map((server) => ({ server, installed: serverInstanceByCloudId.get(server.id) })),
        [joinedServers, serverInstanceByCloudId],
    );

    const loaders = useMemo(() => Array.from(new Set(instances.map((i) => i.loader))).filter(Boolean), [instances]);

    const library = useMemo(() => {
        const list = instances.filter((i) => !i.cloudId && (loader === "all" || i.loader === loader));
        return list.sort(byLastPlayed);
    }, [instances, loader]);

    const featuredNews = newsletters.slice(0, NEWS_COUNT);
    // The big panel: the pack played last, else the first one.
    const featured = useMemo(() => [...instances].sort(byLastPlayed)[0], [instances]);

    // News reader: step through all newsletters, arrow keys too.
    const selectedNewsIndex = selectedNews ? Math.max(0, newsletters.findIndex((n) => n.id === selectedNews.id)) : -1;
    const stepNews = (dir: 1 | -1) => {
        if (!newsletters.length || selectedNewsIndex < 0) return;
        setSelectedNews(newsletters[(selectedNewsIndex + dir + newsletters.length) % newsletters.length]);
    };
    useEffect(() => {
        if (!selectedNews) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "ArrowLeft") stepNews(-1);
            else if (e.key === "ArrowRight") stepNews(1);
            else if (e.key === "Escape") setSelectedNews(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    const newsDate = (n: Newsletter) => new Date(n.sentAt || n.createdAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });

    const featuredIcon = featured?.icon;

    return (
        <div className="relative space-y-6">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,26rem)]">
                {/* Continue playing */}
                <section
                    onClick={() => featured && openInstance(featured)}
                    className={`relative ${HERO_HEIGHT} overflow-hidden rounded-sm ${featured ? "cursor-pointer" : ""}`}
                >
                    <img src={featured?.banner || appBanner} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
                    <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/35 to-transparent" />
                    <div className={`absolute bottom-6 left-6 flex flex-wrap items-end justify-between gap-4 text-white right-6`}>
                        {featured ? (
                            <>
                                <div className="flex min-w-0 flex-col gap-4">
                                    <div className="flex min-w-0 items-center gap-4">
                                        {featuredIcon && <img src={featuredIcon} alt="" draggable={false} className="h-18 w-18 shrink-0 object-contain" />}
                                        <div className="min-w-0">
                                            {featured.lastPlayedAt && <p className="text-sm text-white/75">{t("library_continue_playing")}</p>}
                                            <h1 className="font-display truncate text-4xl leading-tight">{featured.name}</h1>
                                            <p className="text-sm text-white/80">{getLoaderLabel(featured.loader)} {featured.minecraftVersion}</p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                                        {featured.lastPlayedAt && (
                                            <div>
                                                <p className="text-sm text-white/70">{t("home_last_played")}</p>
                                                <p className="text-2xl leading-tight">{daysAgo(featured.lastPlayedAt, locale)}</p>
                                            </div>
                                        )}
                                        {featured.totalPlayTime > 0 && (
                                            <div>
                                                <p className="text-sm text-white/70">{t("total_playtime")}</p>
                                                <p className="text-2xl leading-tight">{formatPlayTime(featured.totalPlayTime, { minutes: t("minutes_unit"), hours: t("hours_unit") })}</p>
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); playInstance(featured); }}
                                            className="flex h-15 w-52 shrink-0 items-center justify-center gap-2 rounded-sm text-xl font-semibold transition-[filter] hover:brightness-105"
                                            style={{ backgroundColor: colors.secondary, color: "#111" }}
                                        >
                                            <Icons.Play className="h-6 w-6 fill-current" />
                                            {t("play")}
                                        </button>
                                    </div>
                                </div>
                            </>
                        ) : instancesLoaded ? (
                            <>
                                <p className="font-display text-3xl">{t("create_mod_pack_first")}</p>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab?.("modpack")}
                                    className="h-12 rounded-sm px-6 font-semibold"
                                    style={{ backgroundColor: colors.secondary, color: "#111" }}
                                >
                                    {t("library")}
                                </button>
                            </>
                        ) : null}
                    </div>
                    {!session && (
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); openModal("login"); }}
                            className="absolute right-6 top-6 h-11 rounded-sm px-5 text-sm font-semibold"
                            style={{ backgroundColor: colors.secondary, color: "#111" }}
                        >
                            {t("login")}
                        </button>
                    )}
                </section>

                {/* News */}
                <section className="flex min-h-0 flex-col lg:h-[clamp(20rem,48vh,27rem)]">
                    <h2 className="font-display mb-2 text-2xl" style={{ color: colors.onSurface }}>{t("whats_new")}</h2>
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto custom-scrollbar">
                        {featuredNews.map((n) => (
                            <button
                                key={n.id}
                                type="button"
                                onClick={() => setSelectedNews(n)}
                                className="flex w-full items-stretch overflow-hidden rounded-sm text-left transition-[filter] hover:brightness-95"
                                style={{ backgroundColor: colors.surfaceContainer }}
                            >
                                <img src={n.imageUrl || appBanner} alt="" draggable={false} className="h-24 w-36 shrink-0 object-cover" />
                                <span className="min-w-0 flex-1 px-4 py-3">
                                    <span className="line-clamp-2 text-base font-medium leading-snug" style={{ color: colors.onSurface }}>{stripMarkdown(n.subject)}</span>
                                    <span className="mt-1 block truncate text-[13px]" style={{ color: colors.onSurfaceVariant }}>
                                        {n.tag ? `${n.tag} · ` : ""}{newsDate(n)}
                                    </span>
                                </span>
                            </button>
                        ))}
                        {featuredNews.length === 0 && (newsletterLoading
                            ? [0, 1, 2].map((i) => <div key={i} className="h-24 animate-skeleton-wave rounded-sm" style={{ backgroundColor: colors.surfaceContainer }} />)
                            : <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t("no_news_yet")}</p>)}
                    </div>
                </section>
            </div>

            <ServersNow
                entries={serverEntries}
                labels={{
                    title: t("home_servers_now"),
                    join: t("home_join"),
                    install: t("install"),
                    offline: t("server_offline"),
                    playersOnline: t("home_players_online"),
                }}
                onOpen={openServerDetail}
                onJoin={({ server, installed }) => (installed ? playInstance(installed) : installServerPack(server))}
                colors={colors}
            />

            {/* Library: own packs + server packs in a wrapping grid (no sideways scrolling). */}
            <div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setActiveTab?.("modpack")} className="mr-2 flex items-center gap-1" style={{ color: colors.onSurface }}>
                        <h2 className="font-display text-2xl">{t("library")}</h2>
                        <Icons.ChevronRight className="h-5 w-5" />
                    </button>
                    {loaders.length > 1 && ["all", ...loaders].map((key) => (
                        // The active fill is one shared pill that slides between filters (z-1 over the
                        // inactive fills, under every label at z-2).
                        <motion.button
                            key={key}
                            onClick={() => setLoader(key)}
                            className={`relative h-8 px-3 rounded-full text-sm font-semibold transition-colors ${loader === key ? "" : "hover:brightness-110"}`}
                            style={loader === key ? { color: "#111" } : { backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface }}
                            {...m.pressable}
                        >
                            {loader === key && (
                                <motion.span
                                    layoutId="home-library-filter-pill"
                                    transition={m.tabIndicator}
                                    className="absolute inset-0 z-1 rounded-full"
                                    style={{ backgroundColor: colors.secondary }}
                                />
                            )}
                            <span className="relative z-2">{key === "all" ? t("all") : getLoaderLabel(key as GameInstance["loader"])}</span>
                        </motion.button>
                    ))}
                </div>

                {library.length > 0 || serverPacks.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                        {library.map((instance) => (
                            <LibraryRow
                                key={instance.id}
                                banner={instance.banner}
                                icon={instance.icon}
                                name={instance.name}
                                meta={<>{getLoaderLabel(instance.loader)} {instance.minecraftVersion}</>}
                                onOpen={() => openInstance(instance)}
                                actionLabel={t("play")}
                                actionIcon={<Icons.Play className="h-5 w-5 fill-current" />}
                                primary
                                onAction={() => playInstance(instance)}
                                colors={colors}
                            />
                        ))}
                        {serverPacks.map(({ server, installed }) => (
                            <LibraryRow
                                key={server.id}
                                banner={installed?.banner || server.bannerUrl}
                                icon={installed?.icon || server.iconUrl}
                                name={installed?.name || server.name}
                                meta={installed ? <>{getLoaderLabel(installed.loader)} {installed.minecraftVersion}</> : t("not_installed")}
                                onOpen={() => openServerDetail(server)}
                                actionLabel={installed ? t("play") : t("install")}
                                actionIcon={installed ? <Icons.Play className="h-5 w-5 fill-current" /> : <Icons.Download className="h-5 w-5" />}
                                primary={!!installed}
                                onAction={() => (installed ? playInstance(installed) : installServerPack(server))}
                                colors={colors}
                            />
                        ))}
                    </div>
                ) : instancesLoaded && !loadingServers ? (
                    <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t("no_results")}</p>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-sm" style={{ backgroundColor: colors.surfaceContainerHigh }} />)}
                    </div>
                )}
            </div>

            <AnimatePresence>
            {selectedNews && (
                <motion.div
                    key="home-news-reader"
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-black/70 backdrop-blur-sm"
                    onClick={() => setSelectedNews(null)}
                    variants={m.modal.backdrop}
                    {...m.states}
                >
                    {/* Wide, low reader: the art sets the height, the article scrolls beside it. */}
                    <motion.div
                        role="dialog"
                        aria-modal="true"
                        className="relative flex w-full max-w-5xl flex-col overflow-hidden rounded-sm md:flex-row"
                        style={{ backgroundColor: colors.surface }}
                        onClick={(e) => e.stopPropagation()}
                        variants={m.modal.panel}
                    >
                        <div className="relative aspect-video shrink-0 overflow-hidden bg-black md:w-[62%]">
                            <img src={selectedNews.imageUrl || appBanner} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
                            <img src={selectedNews.imageUrl || appBanner} alt={selectedNews.subject} className="relative h-full w-full object-contain" />
                        </div>

                        <div className="relative min-h-72 flex-1">
                            <div key={selectedNews.id} className="absolute inset-0 flex flex-col animate-fade-in">
                                <div className="flex items-center gap-2 px-5 pt-4">
                                    {selectedNews.tag && (
                                        <span className="flex h-6 items-center rounded-sm px-2 text-xs font-semibold" style={{ backgroundColor: colors.secondary, color: "#111" }}>
                                            {selectedNews.tag}
                                        </span>
                                    )}
                                    <span className="text-[13px]" style={{ color: colors.onSurfaceVariant }}>{newsDate(selectedNews)}</span>
                                    <button
                                        className="ml-auto flex h-8 w-8 items-center justify-center rounded-sm transition hover:bg-black/5"
                                        style={{ color: colors.onSurface }}
                                        onClick={() => setSelectedNews(null)}
                                        aria-label={t("close")}
                                    >
                                        <Icons.X className="h-5 w-5" />
                                    </button>
                                </div>
                                <h2 className="font-display px-5 pb-2 pt-1 text-2xl leading-tight" style={{ color: colors.onSurface }}>{stripMarkdown(selectedNews.subject)}</h2>
                                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-3" style={{ color: colors.onSurface }}>
                                    <SimpleMarkdown content={selectedNews.content} className="text-sm leading-relaxed" />
                                </div>
                                {newsletters.length > 1 && (
                                    <div className="flex items-center justify-end gap-1 border-t px-3 py-2" style={{ borderColor: colors.outlineVariant, color: colors.onSurface }}>
                                        <span className="mr-auto pl-2 text-[13px] tabular-nums" style={{ color: colors.onSurfaceVariant }}>
                                            {selectedNewsIndex + 1} / {newsletters.length}
                                        </span>
                                        <button onClick={() => stepNews(-1)} aria-label={t("back")} className="pressable flex h-9 w-9 items-center justify-center rounded-sm hover:bg-black/5">
                                            <Icons.ChevronLeft className="h-5 w-5" />
                                        </button>
                                        <button onClick={() => stepNews(1)} aria-label={t("next")} className="pressable flex h-9 w-9 items-center justify-center rounded-sm hover:bg-black/5">
                                            <Icons.ChevronRight className="h-5 w-5" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
            </AnimatePresence>
        </div>
    );
}

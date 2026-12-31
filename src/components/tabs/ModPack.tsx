import React, { useEffect, useMemo, useState, useRef, type Dispatch, type SetStateAction } from "react";
import { useShallow } from "zustand/react/shallow";
import { AnimatePresence, motion } from "framer-motion";
import appBanner from "../../assets/banner.png";
import toast from "react-hot-toast";
import { playClick, toastSuccess, toastError } from "../../lib/sounds";
import { Icons } from "../ui/Icons";
import { InstanceDetail } from "./InstanceDetail";
import { collapseToCard, expandCard } from "./ModPackTabs/expandCard";
import { LiveLog } from "./LiveLog";
import { Skeleton } from "../ui/Skeleton";
import { SmartImage, SmartBackground } from "../ui/SmartImage";
import { useTranslation } from "../../hooks/useTranslation";
import {
    CreateInstanceModal,
    ImportModpackModal,
    DeleteConfirmModal,
    formatPlayTime,
    getLoaderLabel,
} from "./ModPackTabs";
import { useProgressStore } from "../../store/progressStore";
import { useLaunchStore } from "../../store/launchStore";
import { useInstances } from "../../hooks/useInstances";
import { useFileDrop } from "../../hooks/useFileDrop";
import { importErrorText } from "../../lib/export";
import { hasExtension, shortList } from "../../lib/files";
import { useUiStore } from "../../store/uiStore";
import { useAuthStore } from "../../store/authStore";
import { Portal } from "../ui/Portal";
import {
    getLaunchPolicyForInstance,
    shouldShowLaunchSpinner,
    shouldShowStopButton,
} from "../../lib/launchPolicy";
import {
    isInstallTargetActive,
    isInstanceInstallLocked,
} from "../../lib/installLock";
import { type AuthSession, type Server, type GameInstance, type LauncherConfig } from "../../types/launcher";
import { useMotionPreset } from "../../lib/motion";
import { createLaunchWatchdog, type LaunchWatchdog } from "../../lib/launchWatchdog";

// App banner (src/assets) is the fallback for any card without its own art.
const DEFAULT_MODPACK_BANNER = appBanner;

interface ModPackProps {
    colors: any;
    config: LauncherConfig;
    setImportModpackOpen: (open: boolean) => void;
    setActiveTab: (tab: string) => void;
    setSettingsTab?: (tab: any) => void;
    onShowConfirm?: (options: any) => void;
    isActive?: boolean;
    selectedServer: Server | null;
    selectedInstance?: GameInstance | null;
    setSelectedInstance?: Dispatch<SetStateAction<GameInstance | null>>;
    session?: AuthSession | null;
    updateConfig?: (newConfig: Partial<LauncherConfig>) => void;
    language: "th" | "en";
    handleRepair?: (id: string) => void | Promise<void>;
}

const isCancellationError = (msg: unknown): boolean => {
    if (typeof msg !== "string" || !msg) return false;
    const lower = msg.toLowerCase();
    return lower.includes("cancelled") || lower.includes("cancel");
};

const Spinner = ({ className = "w-4 h-4" }: { className?: string }) => (
    <div className={`${className} border-2 border-current border-t-transparent rounded-full animate-spin`} />
);

export function ModPack({
    colors,
    config,
    setActiveTab,
    setSettingsTab,
    onShowConfirm,
    isActive = true,
    selectedInstance = null,
    setSelectedInstance = () => {},
    session,
    updateConfig,
    language,
    handleRepair,
}: ModPackProps) {
    const { t } = useTranslation(language);
    const m = useMotionPreset();
    // Press feedback for buttons that sit on a card: the press stays on the
    // button instead of also pressing the card underneath.
    const cornerTap = { ...m.pressable, propagate: { tap: false } };
    const { accounts, setSession: setAuthSession, updateAccount } = useAuthStore(useShallow((s) => ({ accounts: s.accounts, setSession: s.setSession, updateAccount: s.updateAccount })));
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
    // launchingId อยู่ใน global store เพื่อให้สถานะ "กำลังเปิด" รอดการสลับแท็บ
    const launchingId = useLaunchStore((s) => s.launchingId);
    const setLaunchingId = useLaunchStore((s) => s.setLaunchingId);
    const [showImportModal, setShowImportModal] = useState(false);
    const [logViewerInstanceId, setLogViewerInstanceId] = useState<string | null>(null);
    const [refreshTrigger] = useState(0);
    const [showCreateMenu, setShowCreateMenu] = useState(false);
    const createMenuRef = useRef<HTMLDivElement>(null);
    const createButtonRef = useRef<HTMLButtonElement>(null);
    const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);

    useEffect(() => {
        if (!showCreateMenu) return;
        const updatePos = () => {
            const rect = createButtonRef.current?.getBoundingClientRect();
            if (rect) {
                setMenuPos({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
            }
        };
        updatePos();
        const handler = (e: MouseEvent) => {
            const target = e.target as Node;
            if (
                createMenuRef.current && !createMenuRef.current.contains(target) &&
                createButtonRef.current && !createButtonRef.current.contains(target)
            ) {
                setShowCreateMenu(false);
            }
        };
        document.addEventListener("mousedown", handler);
        window.addEventListener("resize", updatePos);
        window.addEventListener("scroll", updatePos, true);
        return () => {
            document.removeEventListener("mousedown", handler);
            window.removeEventListener("resize", updatePos);
            window.removeEventListener("scroll", updatePos, true);
        };
    }, [showCreateMenu]);

    const {
        instances, isLoading, playingInstances, joinedServers, loadingServers,
        loadInstances, handleDelete, handleDuplicate, handleUpdate, handleOpenFolder,
        setPlayingInstances,
    } = useInstances({ session, t, isActive, selectedInstance, setSelectedInstance });

    const {
        isInstalling, setInstalling,
        setInstallProgress,
        setInstallMinimized,
        operationType, setOperationType,
        installingInstanceId, setInstallingInstanceId,
    } = useProgressStore(useShallow((s) => ({
        isInstalling: s.isInstalling,
        setInstalling: s.setInstalling,
        setInstallProgress: s.setInstallProgress,
        setInstallMinimized: s.setInstallMinimized,
        operationType: s.operationType,
        setOperationType: s.setOperationType,
        installingInstanceId: s.installingInstanceId,
        setInstallingInstanceId: s.setInstallingInstanceId,
    })));

    const installLockState = { isInstalling, operationType, installingInstanceId };

    const removeFromPlaying = (id: string) => {
        setPlayingInstances(prev => {
            const s = new Set(prev);
            s.delete(id);
            return s;
        });
    };

    const handleOpenInstanceDetail = (instance: GameInstance, card: HTMLElement) => {
        const open = () => setSelectedInstance(instance);
        if (m.reduced) open();
        else void expandCard(card, instance.id, open);
    };

    const handleCloseInstanceDetail = (id: string) => {
        const close = () => {
            setSelectedInstance(null);
            loadInstances();
        };
        if (m.reduced) close();
        else collapseToCard(id, close);
    };



    // One object per Play press, so a stale launch that resolves late can't
    // clear the state of a newer one.
    const launchRef = useRef<{ cancelled: boolean; watchdog: LaunchWatchdog } | null>(null);

    const handleLaunchStalled = async (launch: { cancelled: boolean }) => {
        // cancel_launch refuses once the game process exists, so a game that
        // started late is left running.
        if (!(await window.api?.cancelLaunch?.())) return;
        launch.cancelled = true;
        if (launchRef.current === launch) {
            launchRef.current = null;
            setLaunchingId(null);
            setInstallProgress(null);
        }
        toastError(t('launch_timeout'));
    };

    const handlePlay = async (id: string) => {
        if (launchingId !== null) {
            console.warn(`[ModPack] Play ignored: ${launchingId} is still launching`);
            return;
        }

        playClick();
        const launch: { cancelled: boolean; watchdog: LaunchWatchdog } = {
            cancelled: false,
            watchdog: createLaunchWatchdog(() => void handleLaunchStalled(launch)),
        };
        launchRef.current = launch;
        const isCurrent = () => launchRef.current === launch;
        setLaunchingId(id);

        // instances_launch resolves only once the JVM is spawned, so surface the
        // backend's prepare stages (download/extract) while we wait.
        const removeLaunchProgress = (window.api as any)?.onLaunchProgress?.(
            (progress: { stage?: string; message?: string; progress?: number }) => {
                launch.watchdog.touch();
                if (!isCurrent()) return;
                if (progress?.stage === "running") {
                    setInstallProgress(null);
                    return;
                }
                setInstallProgress({
                    stage: progress?.stage || "preparing",
                    message: progress?.message || t('launching'),
                    percent: Math.round((progress?.progress ?? 0) * 100),
                });
            },
        );

        // Server-backed instances sync mods first; that step reports on the
        // install-progress channel, so mirror it into the same modal.
        const removeSyncProgress = (window.api as any)?.onInstallProgress?.(
            (p: { type?: string; task?: string; percent?: number; current?: number; total?: number }) => {
                launch.watchdog.touch();
                if (!isCurrent() || p?.type === "sync-complete") return;
                setInstallProgress({
                    stage: p?.type || "sync",
                    message: p?.task || t('syncing') || 'Syncing...',
                    percent: typeof p?.percent === "number" ? p.percent : 0,
                });
            },
        );

        try {
            const targetInstance = instances.find((item) => item.id === id);
            const launchPolicy = getLaunchPolicyForInstance(targetInstance);
            const isServerInstance = launchPolicy.isServerBacked;

            if (launchPolicy.suppressInstallProgressModal) {
                setInstalling(false);
                setInstallProgress(null);
                setInstallMinimized(false);
                setOperationType(null);
                setInstallingInstanceId(null);
            }

            if (isServerInstance && session?.authType === "catid" && session.minecraftUuid) {
                const linkedMsAccount = accounts.find(
                    (account) => account.authType === "microsoft" && account.uuid === session.minecraftUuid,
                );

                if (linkedMsAccount) {
                    const switchedSession = await window.api?.setActiveSession?.(linkedMsAccount);
                    if (switchedSession) {
                        setAuthSession(switchedSession as AuthSession);
                        updateAccount(switchedSession as AuthSession);
                    }
                } else {
                    toastError(t('session_expired_login_server'));
                    return;
                }
            }

            const refreshResult = await window.api?.authRefreshToken?.();
            if (refreshResult?.ok) useAuthStore.getState().rememberLiveTokens(refreshResult.account as AuthSession | undefined);
            if (refreshResult && refreshResult.ok === false) {
                const refreshErr = typeof refreshResult.error === "string" ? refreshResult.error : "";
                toastError(refreshErr || t('session_expired_login_server'));
                return;
            }

            if (launch.cancelled) return;
            const result = await window.api?.instancesLaunch?.(id, launchPolicy.launchOptions);
            console.log("[ModPack] instancesLaunch result:", result);

            // Stop or the stall watchdog already moved the launch generation
            // on, so the backend dropped this launch's game process itself.
            if (launch.cancelled) {
                removeFromPlaying(id);
                return;
            }

            if (result?.ok) {
                toastSuccess(result.message || t('launching'));
                setPlayingInstances(prev => new Set(prev).add(id));
            } else {
                const errorMessage = result?.message || t('launch_failed');
                const lowerMsg = errorMessage.toLowerCase();
                // Forge/NeoForge installer failures mention "JVM"/"java.net..." in their
                // log dump — don't misread those as a missing-Java problem.
                const isInstallerError = lowerMsg.includes("installer exited") || lowerMsg.includes("installer finished");
                const isJavaError = !isInstallerError && (lowerMsg.includes("java") || lowerMsg.includes("jre") || lowerMsg.includes("java_home"));

                if (isJavaError && onShowConfirm && setSettingsTab) {
                    const javaVersionMatch = errorMessage.match(/Java (\d+)/i);
                    const requiredVersion = javaVersionMatch ? parseInt(javaVersionMatch[1]) : 0;

                    onShowConfirm({
                        title: t('java_not_found_prompt'),
                        message: `${errorMessage}\n${t('install_java_now_ask')}`,
                        confirmText: t('install_now'),
                        cancelText: t('later'),
                        tertiaryText: t('go_to_install_page'),
                        confirmColor: "#22c55e",
                        onConfirm: () => {
                            if (requiredVersion > 0 && (window.api as any)?.installJava) {
                                setActiveTab("settings");
                                setSettingsTab("java");
                                toastSuccess(t('downloading_java_dot'));
                                setTimeout(() => {
                                    (window.api as any).installJava(requiredVersion)
                                        .then((result: any) => {
                                            if (result?.ok && result.path) {
                                                const pathKey =
                                                    requiredVersion >= 25
                                                        ? "java25"
                                                        : requiredVersion >= 21
                                                            ? "java21"
                                                            : requiredVersion >= 17
                                                                ? "java17"
                                                                : "java8";
                                                if (updateConfig) {
                                                    updateConfig({
                                                        javaPaths: { ...config.javaPaths, [pathKey]: result.path },
                                                    });
                                                }
                                                toastSuccess(t('java_install_success_simple'));
                                            }
                                        })
                                        .catch((err: any) => {
                                            toastError(t('java_install_failed_prompt') + ": " + (err.message || "Unknown error"));
                                        });
                                }, 1000);
                            } else {
                                setActiveTab("settings");
                                setSettingsTab("java");
                            }
                        },
                        onTertiary: () => {
                            setActiveTab("settings");
                            setSettingsTab("java");
                        },
                    });
                } else {
                    toastError(errorMessage);
                }
                removeFromPlaying(id);
            }
        } catch (error: any) {
            toastError(error?.message || t('error_occurred'));
            removeFromPlaying(id);
        } finally {
            launch.watchdog.stop();
            removeLaunchProgress?.();
            removeSyncProgress?.();
            if (isCurrent()) {
                launchRef.current = null;
                setLaunchingId(null);
                setInstallProgress(null);
            }
        }
    };

    // Play pressed on Home: run the normal launch flow (account switch, Java
    // checks, progress) once this tab has the instance list.
    const pendingLaunchId = useUiStore((state) => state.pendingLaunchId);
    const setPendingLaunchId = useUiStore((state) => state.setPendingLaunchId);
    useEffect(() => {
        if (!pendingLaunchId || isLoading) return;
        if (!instances.some((item) => item.id === pendingLaunchId)) return;
        setPendingLaunchId(null);
        void handlePlay(pendingLaunchId);
    }, [pendingLaunchId, isLoading, instances]);

    // Same hand-off for "Install" on a server modpack card on Home.
    const pendingInstallServerId = useUiStore((state) => state.pendingInstallServerId);
    const setPendingInstallServerId = useUiStore((state) => state.setPendingInstallServerId);
    useEffect(() => {
        if (!pendingInstallServerId) return;
        setPendingInstallServerId(null);
        void handleInstallServerInstance(pendingInstallServerId);
    }, [pendingInstallServerId]);

    const handleStop = async (id: string) => {
        const wasLaunching = launchingId === id;
        if (wasLaunching && launchRef.current) {
            launchRef.current.cancelled = true;
            launchRef.current.watchdog.stop();
            launchRef.current = null;
            setLaunchingId(null);
            setInstallProgress(null);
        }

        try {
            await window.api?.killGame?.(id);
            removeFromPlaying(id);
            toast.success(t('stop_command_sent'));
        } catch (error) {
            toast.error(t('stop_failed_server'));
        }
    };

    const handleImportModpack = async (filePath?: string) => {
        try {
            const targetPath = filePath || await window.api?.browseModpack?.();
            if (!targetPath) return;

            setShowImportModal(false);
            setOperationType("install");
            setInstalling(true);
            setInstallProgress({ stage: "extracting", message: t('extracting_modpack_dot') });

            const result = await window.api?.modpackInstall?.(targetPath);

            if (result?.ok && result.instance) {
                const missing = result.failedFiles ?? [];
                if (missing.length > 0) {
                    toast(t('import_missing_files', { count: missing.length, files: shortList(missing) }), { duration: 12000, icon: "⚠️" });
                } else {
                    toast.success(t('install_complete'));
                }
                loadInstances();
            } else {
                const errMsg = typeof result?.error === 'string' ? result.error : '';
                if (errMsg && !isCancellationError(errMsg)) {
                    const known = importErrorText(errMsg);
                    toast.error(known ? t(known) : errMsg);
                }
            }
        } catch (error: any) {
            const catchMsg = typeof error?.message === 'string' ? error.message : '';
            if (catchMsg && !isCancellationError(catchMsg)) {
                toast.error(error.message || t('error_occurred'));
            }
        } finally {
            setInstalling(false);
            setInstallProgress(null);
            setOperationType(null);
        }
    };

    const isDragging = useFileDrop(isActive && showImportModal, (paths) => {
        const pack = paths.find((path) => hasExtension(path, [".rlpack", ".mrpack", ".zip"]));
        if (pack) void handleImportModpack(pack);
        else toast.error(t('drag_mrpack_zip'));
    });

    const handleInstallServerInstance = async (id?: string) => {
        setOperationType("install");
        setInstalling(true);
        setInstallMinimized(false);
        setInstallProgress({ stage: "sync-start", type: "sync-start", message: t('starting_install') });
        if (id) setInstallingInstanceId(id);

        // Interim progress is driven by the install-progress/modpack-install-progress
        // events useGameEvents subscribes to globally (rendered as the toast progress
        // card in LauncherAppShell) — a second toast.loading() here used to fight it
        // for the same corner of the screen with no percent/cancel of its own.
        try {
            const result = id
                ? await (window.api as any)?.instancesCloudInstall?.(id)
                : await (window.api as any)?.instancesCloudSync?.();

            if (result?.ok) {
                toast.success(t('install_complete'));
                loadInstances();
            } else {
                const installErr = typeof result?.error === 'string' ? result.error : '';
                if (isCancellationError(installErr)) return;
                const errMsg = installErr || t('install_failed');
                if (errMsg.includes("401") || errMsg.includes("Unauthorized")) {
                    toast.error(t('session_expired'));
                } else if (errMsg.includes("Not logged in")) {
                    toast.error(t('login_before_use'));
                } else {
                    toast.error(errMsg);
                }
            }
        } catch (error: any) {
            if (!isCancellationError(error?.message)) {
                toast.error(error?.message || t('error_occurred'));
            }
        } finally {
            setInstalling(false);
            setInstallingInstanceId(null);
            setInstallProgress(null);
            setInstallMinimized(false);
            setOperationType(null);
        }
    };

    const stagedRevealStyle = (delayMs: number): React.CSSProperties => ({
        animationDelay: `${delayMs}ms`,
        opacity: 0,
    });

    const renderModPackSkeleton = (i: number) => (
        <div
            key={i}
            className="rounded-sm h-42 min-[1600px]:h-auto min-[1600px]:aspect-3/1 animate-skeleton-wave"
            style={{ backgroundColor: colors.surfaceContainer, animationDelay: `${Math.min(i * 30, 150)}ms` }}
        />
    );

    const handleSetBanner = async (instanceId: string) => {
        const data = await window.api?.browseIcon?.();
        if (data) {
            handleUpdate(instanceId, { banner: data });
        }
    };

    // Banner card: art fills it, icon + name sit bottom-left. Hover or keyboard focus slides up
    // the facts line and the actions; `pinned` keeps them open while installing or running.
    const renderCardShell = ({ key, index, banner, onOpen, icon, name, meta, badge, actions, dimArt, pinned }: {
        key: string;
        index: number;
        banner: string;
        onOpen?: (card: HTMLElement) => void;
        icon?: string;
        name: string;
        meta: React.ReactNode;
        badge?: React.ReactNode;
        actions: React.ReactNode;
        dimArt?: boolean;
        pinned?: boolean;
    }) => (
        <motion.div
            key={key}
            data-card={key}
            variants={m.showcaseItem}
            custom={index}
            {...m.states}
            {...(onOpen ? m.hoverLift : { whileHover: m.hoverLift.whileHover })}
        >
        <SmartBackground
            trigger={refreshTrigger}
            src={banner}
            onClick={onOpen && ((event) => onOpen(event.currentTarget))}
            className={`group relative overflow-hidden rounded-sm h-42 min-[1600px]:h-auto min-[1600px]:aspect-3/1 ${onOpen ? "cursor-pointer" : ""}`}
            style={{ backgroundColor: colors.surfaceContainer }}
        >
            <div
                data-card-art
                className={`absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105 ${dimArt ? "grayscale opacity-50" : ""}`}
                style={{ backgroundImage: "inherit" }}
            />
            <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/35 to-transparent" />

            {badge && <div className="absolute top-2 right-2 z-10">{badge}</div>}

            <div className="absolute inset-x-0 bottom-0 z-10 p-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div data-card-icon className="w-10 h-10 shrink-0">
                        {icon ? (
                            <SmartImage trigger={refreshTrigger} src={icon} alt="" className={`w-full h-full object-contain rounded-sm ${dimArt ? "grayscale opacity-60" : ""}`} />
                        ) : (
                            <div className="w-full h-full rounded-sm flex items-center justify-center bg-white/15 text-white backdrop-blur-md">
                                <Icons.Box className="w-5 h-5" />
                            </div>
                        )}
                    </div>
                    <h3 className="font-bold text-xl text-white truncate leading-tight">{name}</h3>
                </div>
                <div data-card-actions className={`grid transition-[grid-template-rows,opacity] duration-200 ${pinned ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 group-hover:grid-rows-[1fr] group-hover:opacity-100 group-has-focus-visible:grid-rows-[1fr] group-has-focus-visible:opacity-100"}`}>
                    <div className="overflow-hidden">
                        <p className="text-white/85 text-sm truncate pt-1 font-medium">{meta}</p>
                        <div className="flex items-stretch gap-2 pt-2" onClick={(e) => e.stopPropagation()}>
                            {actions}
                        </div>
                    </div>
                </div>
            </div>
        </SmartBackground>
        </motion.div>
    );

    const primaryButton = "h-10 flex-1 min-w-0 rounded-xs flex items-center justify-center gap-2 font-bold text-base transition-[filter,opacity] hover:brightness-105 disabled:opacity-50 disabled:pointer-events-none";
    const iconButton = "h-10 w-10 rounded-xs flex items-center justify-center shrink-0 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75";

    const renderPlayButton = (id: string, showStop: boolean, showSpinner: boolean, locked: boolean) => (
        <motion.button
            {...cornerTap}
            type="button"
            onClick={(e) => { e.stopPropagation(); playClick(); showStop ? handleStop(id) : handlePlay(id); }}
            disabled={locked}
            className={primaryButton}
            style={{ backgroundColor: showStop ? "#ef4444" : colors.secondary, color: showStop ? "#fff" : "#1a1a1a" }}
        >
            {locked ? (
                <><Spinner />{t('installing')}</>
            ) : showStop ? (
                <>
                    {showSpinner ? <Spinner /> : <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h12v12H6z" /></svg>}
                    {t('stop')}
                </>
            ) : (
                <>
                    <Icons.Play className="w-5 h-5 fill-current" />
                    {t('play')}
                </>
            )}
        </motion.button>
    );

    const renderMyModPackCard = (instance: GameInstance, index: number) => {
        const isLaunching = launchingId === instance.id;
        const isPlaying = playingInstances.has(instance.id);
        const isInstallingThisInstance = isInstanceInstallLocked(instance, installLockState);
        const showSpinner = shouldShowLaunchSpinner(isLaunching, isPlaying);
        const showStop = shouldShowStopButton(isLaunching, isPlaying);

        return renderCardShell({
            key: instance.id,
            index,
            banner: instance.banner || DEFAULT_MODPACK_BANNER,
            onOpen: (card) => { playClick(); handleOpenInstanceDetail(instance, card); },
            pinned: showStop || isInstallingThisInstance,
            icon: instance.icon,
            name: instance.name,
            meta: (
                <>
                    {getLoaderLabel(instance.loader)} {instance.minecraftVersion}
                    {instance.totalPlayTime > 0 && ` · ${formatPlayTime(instance.totalPlayTime, { minutes: t('minutes_unit'), hours: t('hours_unit') })}`}
                </>
            ),
            actions: (
                <>
                    {renderPlayButton(instance.id, showStop, showSpinner, isInstallingThisInstance)}
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); handleOpenFolder(instance.id); }} className={iconButton} title={t('open_folder')}>
                        <Icons.Folder className="w-5 h-5" />
                    </motion.button>
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); setLogViewerInstanceId(instance.id); }} className={iconButton} title={t('view_logs')}>
                        <Icons.Terminal className="w-5 h-5" />
                    </motion.button>
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); setDeleteConfirmId(instance.id); }} className={`${iconButton} hover:text-red-500!`} title={t('delete')}>
                        <Icons.Trash className="w-5 h-5" />
                    </motion.button>
                </>
            ),
        });
    };

    const renderInstalledServerCard = (serverInstance: GameInstance, server: Server, index: number) => {
        const isLaunching = launchingId === serverInstance.id;
        const isPlaying = playingInstances.has(serverInstance.id);
        const showStop = shouldShowStopButton(isLaunching, isPlaying);
        const showSpinner = shouldShowLaunchSpinner(isLaunching, isPlaying);
        const isInstallingThisServerInstance = isInstanceInstallLocked(serverInstance, installLockState);
        const autoUpdateOn = serverInstance.autoUpdate !== false;

        return renderCardShell({
            key: serverInstance.id,
            index,
            banner: serverInstance.banner || server.bannerUrl || DEFAULT_MODPACK_BANNER,
            onOpen: (card) => { playClick(); handleOpenInstanceDetail(serverInstance, card); },
            pinned: showStop || isInstallingThisServerInstance,
            icon: serverInstance.icon,
            name: serverInstance.name,
            meta: <>{getLoaderLabel(serverInstance.loader)} {serverInstance.minecraftVersion}</>,
            badge: (
                <motion.button
                    {...cornerTap}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); playClick(); handleUpdate(serverInstance.id, { autoUpdate: !autoUpdateOn }); }}
                    title={autoUpdateOn ? t('instance_auto_update_on') : t('instance_auto_update_off')}
                    role="switch"
                    aria-checked={autoUpdateOn}
                    className={`h-7 pl-3 pr-1 rounded-md flex items-center gap-2 text-sm font-semibold backdrop-blur-md border transition-colors ${autoUpdateOn ? "text-white bg-black/45 border-white/15 hover:bg-black/60" : "text-white/60 bg-black/35 border-white/10 hover:bg-black/55"}`}
                >
                    {t('auto_update')}
                    {/* Mini switch: shows the state at a glance, the whole pill toggles it. */}
                    <span className={`relative w-8 h-5 rounded transition-colors duration-200 ${autoUpdateOn ? "bg-green-500" : "bg-white/20"}`}>
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-xs bg-white transition-transform duration-200 ${autoUpdateOn ? "translate-x-3" : ""}`} />
                    </span>
                </motion.button>
            ),
            actions: (
                <>
                    {renderPlayButton(serverInstance.id, showStop, showSpinner, isInstallingThisServerInstance)}
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); handleOpenFolder(serverInstance.id); }} className={iconButton} title={t('open_folder')}>
                        <Icons.Folder className="w-5 h-5" />
                    </motion.button>
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); setLogViewerInstanceId(serverInstance.id); }} className={iconButton} title={t('view_logs')}>
                        <Icons.Terminal className="w-5 h-5" />
                    </motion.button>
                    <motion.button {...cornerTap} type="button" onClick={(e) => { e.stopPropagation(); playClick(); handleRepair?.(serverInstance.id); }} className={iconButton} title={t('repair_files')}>
                        <Icons.Wrench className="w-5 h-5" />
                    </motion.button>
                </>
            ),
        });
    };

    const renderUninstalledServerCard = (server: Server, index: number) => {
        const isInstallingThisServerCard = isInstallTargetActive(server.id, installLockState);
        const disableServerInstallAction = isInstalling && operationType === "install";

        return renderCardShell({
            key: server.id,
            index,
            banner: server.bannerUrl || DEFAULT_MODPACK_BANNER,
            icon: server.iconUrl,
            name: server.name,
            meta: t('not_installed'),
            dimArt: true,
            pinned: isInstallingThisServerCard,
            actions: (
                <motion.button
                    {...cornerTap}
                    type="button"
                    onClick={() => { playClick(); handleInstallServerInstance(server.storagePath || server.id); }}
                    disabled={disableServerInstallAction}
                    className={primaryButton}
                    style={{ backgroundColor: colors.secondary, color: "#1a1a1a" }}
                >
                    {isInstallingThisServerCard ? <Spinner /> : <Icons.Download className="w-4.5 h-4.5" />}
                    {isInstallingThisServerCard ? t('installing_modpack') : t('install')}
                </motion.button>
            ),
        });
    };

    const myModPacks = useMemo(
        () => instances.filter(i => !i.cloudId),
        [instances],
    );
    const serverInstancesByCloudId = useMemo(() => {
        const byCloudId = new Map<string, GameInstance>();
        for (const instance of instances) {
            if (instance.cloudId) {
                byCloudId.set(instance.cloudId, instance);
            }
        }
        return byCloudId;
    }, [instances]);

    return (
        <>
            <LiveLog
                colors={colors}
                isOpen={logViewerInstanceId !== null}
                onClose={() => setLogViewerInstanceId(null)}
                instanceId={logViewerInstanceId}
            />

            {selectedInstance ? (
                <InstanceDetail
                    instance={selectedInstance}
                    colors={colors}
                    config={config}
                    onBack={() => handleCloseInstanceDetail(selectedInstance.id)}
                    onPlay={handlePlay}
                    onStop={() => handleStop(selectedInstance.id)}
                    onOpenFolder={handleOpenFolder}
                    onDelete={(id) => {
                        handleDelete(id);
                        setSelectedInstance(null);
                    }}
                    onDuplicate={handleDuplicate}
                    onUpdate={handleUpdate}
                    onViewLogs={(id) => setLogViewerInstanceId(id)}
                    onRepair={handleRepair}
                    launchingId={launchingId}
                    isGameRunning={playingInstances.size > 0}
                    playingInstanceId={playingInstances.has(selectedInstance.id) ? selectedInstance.id : (playingInstances.size > 0 ? "OTHER" : null)}
                    isInstallLocked={isInstanceInstallLocked(selectedInstance, installLockState)}
                />
            ) : (
                // Bleeds past <main>'s padding so the hero art runs edge to edge under the title bar.
                <div data-library className="relative">
                    <motion.div
                        className="flex items-center justify-between flex-wrap gap-4"
                        variants={m.showcaseStagger(0.09, 0.05)}
                        initial="hidden" animate="show"
                    >
                        <div className="min-w-0">
                            <motion.h2 variants={m.showcaseUp} className="font-display text-3xl" style={{ color: colors.onSurface }}>
                                {t('library')}
                            </motion.h2>
                            <motion.p variants={m.showcaseUp} className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t('modpacks_subtitle')}</motion.p>
                        </div>
                        <motion.button
                            variants={m.showcaseUp}
                            {...m.pressable}
                            type="button"
                            ref={createButtonRef}
                            onClick={() => { playClick(); setShowCreateMenu(v => !v); }}
                            disabled={isInstalling}
                            className="h-10 flex items-center gap-2 px-5 rounded-xs text-sm font-bold transition-[filter,opacity] hover:brightness-105 disabled:opacity-50"
                            style={{ backgroundColor: colors.secondary, color: "#111" }}
                        >
                            <Icons.Add className="w-5 h-5" />
                            Mod Pack
                            <svg className={`w-4 h-4 transition-transform duration-200 ${showCreateMenu ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="currentColor">
                                <path d="M7 10l5 5 5-5z" />
                            </svg>
                        </motion.button>
                        <Portal>
                        <AnimatePresence>
                        {showCreateMenu && menuPos && (
                                <motion.div
                                    key="modpack-create-menu"
                                    ref={createMenuRef}
                                    variants={m.popover("bottom-end")}
                                    {...m.states}
                                    className="fixed w-92 rounded-xl overflow-hidden"
                                    style={{
                                        top: menuPos.top,
                                        right: menuPos.right,
                                        zIndex: 9999,
                                        backgroundColor: colors.surfaceContainerHigh,
                                        boxShadow: "0 16px 40px -12px rgba(0,0,0,0.4)",
                                        padding: 6,
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() => { playClick(); setShowCreateMenu(false); setShowCreateModal(true); }}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-black/5 text-left"
                                        style={{ color: colors.onSurface }}
                                    >
                                        <Icons.Add className="w-5 h-5 shrink-0" />
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-[15px]">{t('create_modpack_create')}</div>
                                            <div className="text-[13px] truncate" style={{ color: colors.onSurfaceVariant }}>{t('create_your_own')}</div>
                                        </div>
                                    </button>
                                                                        <button
                                        type="button"
                                        onClick={() => { playClick(); setShowCreateMenu(false); setShowImportModal(true); }}
                                        disabled={isInstalling}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-black/5 disabled:opacity-50 text-left"
                                        style={{ color: colors.onSurface }}
                                    >
                                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                                            <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                                        </svg>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-[15px]">{t('import')}</div>
                                            <div className="text-[13px] truncate" style={{ color: colors.onSurfaceVariant }}>.rlpack / .mrpack / .zip</div>
                                        </div>
                                    </button>
                                                                        <button
                                        type="button"
                                        onClick={() => { playClick(); setShowCreateMenu(false); setActiveTab("explore"); }}
                                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-black/5 text-left"
                                        style={{ color: colors.onSurface }}
                                    >
                                        <Icons.Box className="w-5 h-5 shrink-0" />
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-[15px]">{t('add_new_mod_pack_btn')}</div>
                                            <div className="text-[13px] truncate" style={{ color: colors.onSurfaceVariant }}>{t('choose_and_play')}</div>
                                        </div>
                                    </button>
                                </motion.div>
                        )}
                        </AnimatePresence>
                        </Portal>
                    </motion.div>

                    <div className="space-y-6 pt-6">
                    <div>
                        <h3 className="text-lg font-bold mb-3 flex items-center gap-2" style={{ color: colors.onSurface }}>{t('my_mod_packs')}{!isLoading && <span className="text-sm font-semibold px-2 rounded-md" style={{ backgroundColor: colors.surfaceContainerHighest, color: colors.onSurfaceVariant }}>{myModPacks.length}</span>}</h3>
                        {isLoading ? (
                            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                                {Array.from({ length: 9 }).map((_, i) => renderModPackSkeleton(i))}
                            </div>
                        ) : myModPacks.length === 0 ? (
                            <motion.div
                                variants={m.scaleIn}
                                {...m.states}
                                className="rounded-2xl p-8 text-center"
                                style={{ backgroundColor: colors.surfaceContainer }}
                            >
                                <Icons.Box className="w-12 h-12 mx-auto mb-3" style={{ color: colors.onSurfaceVariant, opacity: 0.5 }} />
                                <p className="font-medium mb-1" style={{ color: colors.onSurfaceVariant }}>{t('no_mod_packs')}</p>
                                <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t('create_mod_pack_first')}</p>
                            </motion.div>
                        ) : (
                            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                                {myModPacks.map((instance, i) => renderMyModPackCard(instance, i))}
                            </div>
                        )}
                    </div>

                    <div>
                        <h3 className="text-lg font-bold mb-3 flex items-center gap-2" style={{ color: colors.onSurface }}>{t('server_mod_packs')}{!loadingServers && <span className="text-sm font-semibold px-2 rounded-md" style={{ backgroundColor: colors.surfaceContainerHighest, color: colors.onSurfaceVariant }}>{joinedServers.length}</span>}</h3>

                        {loadingServers ? (
                            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                                <Skeleton className="h-42 min-[1600px]:h-auto min-[1600px]:aspect-3/1 rounded-sm" colors={colors} />
                                <Skeleton className="h-42 min-[1600px]:h-auto min-[1600px]:aspect-3/1 rounded-sm" colors={colors} />
                            </div>
                        ) : joinedServers.length > 0 ? (
                            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                                {joinedServers.map((server, i) => {
                                    const serverInstance = serverInstancesByCloudId.get(server.id);
                                    return serverInstance
                                        ? renderInstalledServerCard(serverInstance, server, i)
                                        : renderUninstalledServerCard(server, i);
                                })}
                            </div>
                        ) : (
                            <motion.div
                                variants={m.scaleIn}
                                {...m.states}
                                className="rounded-2xl p-8 text-center"
                                style={{ backgroundColor: colors.surfaceContainer }}
                            >
                                <Icons.Box className="w-12 h-12 mx-auto mb-3" style={{ color: colors.onSurfaceVariant, opacity: 0.5 }} />
                                <p className="font-medium mb-1" style={{ color: colors.onSurfaceVariant }}>{t('not_joined_server')}</p>
                                <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t('join_server_to_play')}</p>
                            </motion.div>
                        )}
                    </div>

                    <AnimatePresence>
                    {deleteConfirmId && (
                        <DeleteConfirmModal
                            key="delete-confirm"
                            colors={colors}
                            instanceId={deleteConfirmId}
                            onCancel={() => setDeleteConfirmId(null)}
                            onConfirm={(id) => {
                                setDeleteConfirmId(null);
                                handleDelete(id);
                            }}
                            language={language}
                        />
                    )}
                    </AnimatePresence>

                    <AnimatePresence>
                    {showCreateModal && (
                        <CreateInstanceModal
                            key="create-instance"
                            colors={colors}
                            config={config}
                            onClose={() => setShowCreateModal(false)}
                            onInstanceAdded={loadInstances}
                            onCreated={() => setShowCreateModal(false)}
                            language={language}
                        />
                    )}
                    </AnimatePresence>

                    <AnimatePresence>
                    {showImportModal && (
                        <ImportModpackModal
                            key="import-modpack"
                            colors={colors}
                            isDragging={isDragging}
                            isInstalling={isInstalling}
                            onClose={() => setShowImportModal(false)}
                            onImport={() => handleImportModpack()}
                            language={language}
                        />
                    )}
                    </AnimatePresence>
                    </div>
                </div>
            )}
        </>
    );
}

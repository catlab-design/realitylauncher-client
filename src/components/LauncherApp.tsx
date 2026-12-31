import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import gsap from "gsap";
import { toast } from "react-hot-toast";
import { MotionConfig } from "framer-motion";

import { ErrorBoundary as UIErrorBoundary } from "./ui/ErrorBoundary";
import { LauncherAppOverlays } from "./LauncherAppOverlays";
import { LauncherAppShell } from "./LauncherAppShell";
import { getColors } from "./launcherTheme";

import { type AuthSession, type Server, type NewsItem, type LauncherConfig, type GameInstance } from "../types/launcher";
import { playClick, playSucceed, playNotification, setSoundConfig } from "../lib/sounds";
import { useTranslation } from "../hooks/useTranslation";
import { useHotswapPrompt } from "../hooks/useHotswapPrompt";
import { useConfigStore } from "../store/configStore";
import { migrateJavaArguments } from "../store/javaArguments";
import { useAuthStore } from "../store/authStore";
import { useGameEvents } from "../hooks/useGameEvents";
import { useUiStore } from "../store/uiStore";
import { useProgressStore } from "../store/progressStore";
import { PerfTab } from "./PerfTab";
import { useShallow } from "zustand/react/shallow";
import { useStableCallback } from "../hooks/useStableCallback";
import type { MicrosoftLoginStage } from "./auth/MicrosoftVerificationModal";
import { isPageHidden } from "../lib/pageVisibility";
import { effectiveVisuals } from "../lib/performanceMode";
import { isSameAccount } from "../lib/accountTokens";
import {
  FIRST_RUN_LOGIN_PROMPT_KEY,
  hasSeenFirstRunLoginPrompt,
  markFirstRunLoginPromptSeen,
  shouldAutoOpenFirstRunLoginPrompt,
} from "../lib/firstRunOnboarding";

/** Seconds before an auto-downloaded update restarts the launcher into the new version. */
const AUTO_INSTALL_COUNTDOWN_S = 15;
const UPDATE_RECHECK_MS = 30 * 60 * 1000;
/** First auto-update check after start-up, once listeners and config are in place. */
const UPDATE_FIRST_CHECK_MS = 5 * 1000;
/** Retry delay after a failed check or download. */
const UPDATE_RETRY_MS = 5 * 60 * 1000;

function LauncherAppContent() {
  const rootRef = useRef<HTMLDivElement>(null);
  const autoUpdateVersionRef = useRef<string | null>(null);
  const autoInstallVersionRef = useRef<string | null>(null);
  const autoUpdateBusyRef = useRef(false);

  const config = useConfigStore(useShallow((s) => s));
  const visuals = useMemo(() => effectiveVisuals(config), [config]);
  const {
    isInstalling, setInstalling,
    setInstallProgress,
    setInstallMinimized,
    operationType, setOperationType,
    installingInstanceId, setInstallingInstanceId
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

  const { session, accounts, setSession, addAccount, updateAccount, removeAccount: removeAccountAction } = useAuthStore(useShallow((s) => ({
    session: s.session,
    accounts: s.accounts,
    setSession: s.setSession,
    addAccount: s.addAccount,
    updateAccount: s.updateAccount,
    removeAccount: s.removeAccount,
  })));
  const { activeTab, setActiveTab, settingsTab, setSettingsTab, modals, openModal, closeModal, setLastContentTab } = useUiStore(useShallow((s) => ({
    activeTab: s.activeTab,
    setActiveTab: s.setActiveTab,
    settingsTab: s.settingsTab,
    setSettingsTab: s.setSettingsTab,
    modals: s.modals,
    openModal: s.openModal,
    closeModal: s.closeModal,
    setLastContentTab: s.setLastContentTab,
  })));

  const [isLoading, setIsLoading] = useState(true);
  const [authBootstrapComplete, setAuthBootstrapComplete] = useState(false);

  useEffect(() => {
    void window.api?.checkLatestVersion?.().catch(() => {});
    const openLauncher = async () => {
      try {
        await window.api?.windowSetMainMode?.();
      } finally {
        setIsLoading(false);
      }
    };
    if (window.__splash) void window.__splash.open(openLauncher, import.meta.env.VITE_PERF_BENCH === "1");
    else void openLauncher();
  }, []);

  const { t } = useTranslation(config.language);
  const { handleCancelInstall, handleRepair } = useGameEvents({
    t,
    isInstalling,
    setInstalling,
    setInstallProgress,
    setInstallMinimized,
    operationType,
    setOperationType,
    installingInstanceId,
    setInstallingInstanceId,
  });
  const contentTab = activeTab;

  const [selectedServer, setSelectedServer] = useState<Server | null>(null);
  const [selectedInstance, setSelectedInstance] = useState<GameInstance | null>(null);

  useEffect(() => {
  }, [selectedInstance]);

  useEffect(() => {
    if (activeTab !== "settings") {
      setLastContentTab(activeTab);
    }
  }, [activeTab]);

  const loginDialogOpen = modals.login;
  const setLoginDialogOpen = (open: boolean) => open ? openModal('login') : closeModal('login');

  const accountManagerOpen = modals.accountManager;
  const setAccountManagerOpen = (open: boolean) => open ? openModal('accountManager') : closeModal('accountManager');

  const importModpackOpen = modals.importModpack;
  const setImportModpackOpen = (open: boolean) => open ? openModal('importModpack') : closeModal('importModpack');

  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [customColorPending, setCustomColorPending] = useState<string | null>(null);

  const [deviceCodeModalOpen, setDeviceCodeModalOpen] = useState(false);
  const [deviceCodeData, setDeviceCodeData] = useState<{
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresAt: number;
  } | null>(null);
  const [deviceCodePolling, setDeviceCodePolling] = useState(false);
  const [deviceCodeError, setDeviceCodeError] = useState<string | null>(null);
  const [deviceCodeStage, setDeviceCodeStage] = useState<MicrosoftLoginStage | null>(null);
  const [isLinkingMicrosoft, setIsLinkingMicrosoft] = useState(false);
  const [serverRefreshTrigger, setServerRefreshTrigger] = useState(0);
  const [notificationRefreshTrigger, setNotificationRefreshTrigger] = useState(0);

  const [catIDRegisterOpen, setCatIDRegisterOpen] = useState(false);
  const [catIDLoginOpen, setCatIDLoginOpen] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotPasswordStep, setForgotPasswordStep] = useState<'email' | 'reset'>('email');
  const [forgotPasswordEmail, setForgotPasswordEmail] = useState("");
  const [forgotPasswordOtp, setForgotPasswordOtp] = useState("");
  const [forgotPasswordNewPassword, setForgotPasswordNewPassword] = useState("");
  const [showLinkPassword, setShowLinkPassword] = useState(false);
  const [forgotPasswordConfirmNewPassword, setForgotPasswordConfirmNewPassword] = useState("");
  const [isForgotPasswordLoading, setIsForgotPasswordLoading] = useState(false);
  const [linkCatIDOpen, setLinkCatIDOpen] = useState(false);

  const [verificationWaiting, setVerificationWaiting] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verificationExpiresAt, setVerificationExpiresAt] = useState<Date | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [changelogModalOpen, setChangelogModalOpen] = useState(false);
  const [changelogData, setChangelogData] = useState<{ version: string; changelog: string } | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    onClose?: () => void;
    confirmText?: string;
    cancelText?: string;
    confirmColor?: string;
    tertiaryText?: string;
    tertiaryColor?: string;
    onTertiary?: () => void;
  }>({
    open: false,
    title: "",
    message: "",
    onConfirm: () => { },
  });
  const handleShowConfirm = useCallback((options: {
    title: string;
    message: string;
    onConfirm: () => void;
    onClose?: () => void;
    confirmText?: string;
    cancelText?: string;
    confirmColor?: string;
    tertiaryText?: string;
    tertiaryColor?: string;
    onTertiary?: () => void;
  }) => {
    setConfirmDialog({
      ...options,
      open: true,
    });
  }, []);

  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxTab, setInboxTab] = useState<'news' | 'system'>('news');
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [userNotifications, setUserNotifications] = useState<any[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [processingInvitationId, setProcessingInvitationId] = useState<string | null>(null);
  const prevInvRef = useRef<string[]>([]);
  const prevNotificationIdsRef = useRef<string[]>([]);

  const [catIDRegisterData, setCatIDRegisterData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [isRegistering, setIsRegistering] = useState(false);

  const colors = useMemo(
    () => getColors(config.colorTheme, config.theme, config.customColor, visuals.rainbow),
    [config.colorTheme, config.theme, config.customColor, visuals.rainbow]
  );

  useHotswapPrompt(colors.secondary);

  const effectiveThemeMode = useMemo(() => {
    if (config.theme === "auto") {
      const hour = new Date().getHours();
      return hour >= 6 && hour < 18 ? "light" : "dark";
    }
    return config.theme;
  }, [config.theme]);

  // Always a dark bar, whatever the theme: the white logo and white text stay readable.
  const titleBarColors = useMemo(() => {
    return {
      background: '#0c0c0e',
      border: '#26262a',
      text: '#f5f5f5',
      muted: '#b4b4bb',
      hover: 'rgba(255,255,255,0.1)',
      active: 'rgba(255,255,255,0.16)',
      accent: colors.secondary,
      dotRing: '#1c1c1f',
      versionBg: 'rgba(255,255,255,0.14)',
      versionText: '#f5f5f5',
    };
  }, [colors]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", effectiveThemeMode);
  }, [effectiveThemeMode]);

  useEffect(() => {
    setSoundConfig({
      clickSoundEnabled: config.clickSoundEnabled,
      notificationSoundEnabled: config.notificationSoundEnabled
    });
  }, [config.clickSoundEnabled, config.notificationSoundEnabled]);

  useEffect(() => {
    const windowApi = (window as any).api;
    const cleanups: (() => void)[] = [];

    if (windowApi?.onUpdateAvailable) {
      cleanups.push(windowApi.onUpdateAvailable((data: { version: string }) => {
        // With auto-update on, runAutoUpdate() acts on the check result itself;
        // this event can fire before the listener exists (splash screen check).
        if (config.autoUpdateEnabled) {
          return;
        } else {
          toast(t('update_available_toast').replace('{version}', data.version), {
            icon: <i className="fa-solid fa-arrow-up"></i>,
            duration: 8000,
            id: "global-update-available",
          });
        }
      }));
    }

    if (windowApi?.onUpdateDownloaded) {
      cleanups.push(windowApi.onUpdateDownloaded((data: { version: string }) => {
        if (!config.autoUpdateEnabled) return;
        if (autoInstallVersionRef.current === data.version) return;
        autoInstallVersionRef.current = data.version;
        void startAutoInstall(data.version);
      }));
    }

    return () => cleanups.forEach(fn => fn());
  }, [config.autoUpdateEnabled, config.language]);

  // Auto-update: once the new version is downloaded, restart into it after a short countdown
  // (the user can say "later"). While a game is running, or after "later", it installs
  // silently when the launcher closes instead.
  const startAutoInstall = async (version: string) => {
    // A manual download also lands here: a dev build must never run the released installer.
    if (import.meta.env.DEV) return;
    const windowApi = (window as any).api;
    const deferToExit = () => {
      void windowApi?.setInstallUpdateOnExit?.(true);
      toast.success(t('update_ready_next_restart').replace('{version}', version), {
        duration: 8000,
        id: "global-update-downloaded",
      });
    };
    if (await windowApi?.isGameRunning?.().catch(() => false)) {
      deferToExit();
      return;
    }
    let seconds = AUTO_INSTALL_COUNTDOWN_S;
    let cancelled = false;
    const render = () =>
      toast(
        (tt) => (
          <div className="flex items-center gap-3">
            <span className="text-sm">
              {t('update_auto_restart_in').replace('{version}', version).replace('{seconds}', String(seconds))}
            </span>
            <button
              type="button"
              className="h-8 px-3 rounded-full text-xs font-bold text-[#111] shrink-0"
              style={{ backgroundColor: colors.secondary }}
              onClick={() => { cancelled = true; clearInterval(timer); toast.dismiss(tt.id); void windowApi?.installUpdate?.(true); }}
            >
              {t('update_restart_now')}
            </button>
            <button
              type="button"
              className="h-8 px-3 rounded-full text-xs font-semibold opacity-70 hover:opacity-100 shrink-0"
              onClick={() => { cancelled = true; clearInterval(timer); toast.dismiss(tt.id); deferToExit(); }}
            >
              {t('update_later')}
            </button>
          </div>
        ),
        { id: "global-update-restart", duration: Infinity, icon: <i className="fa-solid fa-arrow-up"></i> },
      );
    render();
    const timer = setInterval(async () => {
      if (cancelled) return;
      seconds -= 1;
      if (seconds > 0) { render(); return; }
      clearInterval(timer);
      toast.dismiss("global-update-restart");
      // A game may have started during the countdown.
      if (await windowApi?.isGameRunning?.().catch(() => false)) deferToExit();
      else void windowApi?.installUpdate?.(true);
    }, 1000);
  };

  // Auto-update: check, download, then restart into the new version. Driven by the
  // command results rather than events, so a missed event or a failed download
  // is retried instead of leaving the version marked as handled. Returns true when
  // the next attempt should come sooner (something failed).
  const runAutoUpdate = useStableCallback(async (): Promise<boolean> => {
    const windowApi = (window as any).api;
    // A dev build must never replace itself with the released installer.
    if (import.meta.env.DEV) return false;
    if (!useConfigStore.getState().autoUpdateEnabled || autoUpdateBusyRef.current) return false;
    autoUpdateBusyRef.current = true;
    try {
      const check = await windowApi?.checkLatestVersion?.().catch(() => null);
      if (!check?.ok) return true;
      if (!check.updateAvailable || !check.latest) return false;
      const version: string = check.latest;
      if (autoUpdateVersionRef.current === version) return false;

      toast(t('downloading_update'), {
        icon: <i className="fa-solid fa-download"></i>,
        duration: 4000,
        id: "global-update-downloading",
      });
      const result = await windowApi?.downloadUpdate?.().catch((e: unknown) => ({ ok: false, error: String(e) }));
      if (!result?.ok) {
        console.error("[Update] Auto-update download failed:", result?.error);
        toast.error(t('update_download_failed').replace('{version}', version), {
          duration: 8000,
          id: "global-update-downloading",
        });
        return true;
      }
      // Settings > Update already started this download; its update-downloaded
      // event takes it from here.
      if (result.alreadyInProgress) return false;
      autoUpdateVersionRef.current = version;
      if (autoInstallVersionRef.current !== version) {
        autoInstallVersionRef.current = version;
        void startAutoInstall(version);
      }
      return false;
    } finally {
      autoUpdateBusyRef.current = false;
    }
  });

  useEffect(() => {
    if (!config.autoUpdateEnabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const schedule = (ms: number) => {
      timer = setTimeout(async () => {
        const retrySooner = await runAutoUpdate();
        if (!stopped) schedule(retrySooner ? UPDATE_RETRY_MS : UPDATE_RECHECK_MS);
      }, ms);
    };
    schedule(UPDATE_FIRST_CHECK_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [config.autoUpdateEnabled, runAutoUpdate]);

  const [servers] = useState<Server[]>([]);
  const [news] = useState<NewsItem[]>([]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const savedConfig = await window.api?.getConfig();
        if (!cancelled && savedConfig) {
          // Game launches read config.json, so clear the old tuned default there
          // as well as in the persisted store. Custom arguments are left alone.
          const javaArguments = migrateJavaArguments(savedConfig.javaArguments);
          if (savedConfig.javaArguments !== javaArguments) {
            savedConfig.javaArguments = javaArguments;
            void window.api?.setConfig?.({ javaArguments });
          }
          config.setConfig(savedConfig);
          console.log("[Config] Synced from Electron API");
        }
      } catch { }

      try {
        const savedSession = await window.api?.getSession();
        if (!cancelled && savedSession) {
          
          
          const rawType = (savedSession as any).authType ?? (savedSession as any).type;
          const normalized = { ...savedSession, authType: rawType } as typeof savedSession;

          
          
          
          useAuthStore.getState().rememberLiveTokens(normalized);
          const persisted = useAuthStore.getState().accounts;
          const existing = persisted.find(
            (a) => a.uuid === normalized.uuid && a.authType === normalized.authType,
          );
          if (existing) {
            setSession(existing);
          } else {
            setSession(normalized);
            addAccount(normalized);
          }
        }
      } catch { }
      finally {
        if (!cancelled) {
          setAuthBootstrapComplete(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // The sign-in screens cover the page area, so picking another page leaves them.
  const authTabRef = useRef(activeTab);
  useEffect(() => {
    if (authTabRef.current === activeTab) return;
    authTabRef.current = activeTab;
    setLoginDialogOpen(false);
    setCatIDLoginOpen(false);
    setCatIDRegisterOpen(false);
    setForgotPasswordOpen(false);
    setLinkCatIDOpen(false);
  }, [activeTab]);

  const [isInitialized, setIsInitialized] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsInitialized(true), 500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isAnyAuthFlowOpen =
      loginDialogOpen ||
      catIDLoginOpen ||
      deviceCodeModalOpen ||
      catIDRegisterOpen ||
      forgotPasswordOpen;

    const shouldOpenPrompt = shouldAutoOpenFirstRunLoginPrompt({
      authBootstrapComplete,
      isInitialized,
      isLoading,
      hasSession: Boolean(session),
      accountCount: accounts.length,
      hasSeenPrompt: hasSeenFirstRunLoginPrompt(window.localStorage),
      isAnyAuthFlowOpen,
    });

    if (!shouldOpenPrompt) return;

    markFirstRunLoginPromptSeen(window.localStorage);
    console.log("[Onboarding] Auto-opening login dialog for first-time user", {
      storageKey: FIRST_RUN_LOGIN_PROMPT_KEY,
    });
    setLoginDialogOpen(true);
  }, [
    accounts.length,
    authBootstrapComplete,
    catIDLoginOpen,
    catIDRegisterOpen,
    deviceCodeModalOpen,
    forgotPasswordOpen,
    isInitialized,
    isLoading,
    loginDialogOpen,
    session,
  ]);

  const getRpcStatusFromTab = useCallback(
    (tab: string):
      | "idle"
      | "playing"
      | "launching"
      | "browsing_home"
      | "browsing_explore"
      | "browsing_settings"
      | "browsing_wardrobe"
      | "browsing_about"
      | "browsing_admin"
      | "browsing_modpacks"
      | "browsing_servers" => {
      switch (tab) {
        case "home":
          return "browsing_home";
        case "servers":
          return "browsing_servers";
        case "modpack":
          return "browsing_modpacks";
        case "explore":
          return "browsing_explore";
        case "settings":
          return "browsing_settings";
        case "wardrobe":
          return "browsing_wardrobe";
        case "about":
          return "browsing_about";
        case "admin":
          return "browsing_admin";
        default:
          return "idle";
      }
    },
    [],
  );

  const pickedServer = useUiStore((s) => s.pickedServer);
  const sendRpcStatus = useCallback(() => {
    if (activeTab === "servers" && pickedServer) {
      window.api?.discordRPCUpdate?.("picking_server", pickedServer.name, pickedServer.icon ?? undefined);
    } else {
      window.api?.discordRPCUpdate?.(getRpcStatusFromTab(activeTab));
    }
  }, [activeTab, pickedServer, getRpcStatusFromTab]);

  // Enabling resets the elapsed timer, so it must not re-run on page changes.
  const [rpcReady, setRpcReady] = useState(false);
  useEffect(() => {
    if (!isInitialized || !window.api) return;
    let cancelled = false;
    setRpcReady(false);
    Promise.resolve(window.api.discordRPCSetEnabled?.(!!config.discordRPCEnabled))
      .catch(() => {})
      .finally(() => {
        if (!cancelled && config.discordRPCEnabled) setRpcReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [config.discordRPCEnabled, isInitialized]);

  useEffect(() => {
    if (rpcReady) sendRpcStatus();
  }, [rpcReady, sendRpcStatus]);

  useEffect(() => {
    const fetchAnnouncements = async () => {
      try {
        const data = await window.api?.notificationsFetchAnnouncements?.();
        if (data) {
          setAnnouncements(data);
          console.log("[Notifications] Loaded announcements:", data.length);
        }
      } catch (error) {
        console.error("[Notifications] Error fetching announcements:", error);
      }
    };

    fetchAnnouncements();
  }, []);

  useEffect(() => {
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let expirationTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const clearInboxState = () => {
      setUserNotifications([]);
      setInvitations([]);
      prevNotificationIdsRef.current = [];
      prevInvRef.current = [];
    };

    const syncInbox = async () => {
      if (!session) {
        clearInboxState();
        return;
      }

      setNotificationsLoading(true);
      try {
        const syncData = await window.api?.notificationsSync?.();
        const notificationsData = (syncData && Array.isArray(syncData.notifications))
          ? syncData.notifications
          : (await window.api?.notificationsFetchUser?.()) || [];
        const invitationsData = (syncData && Array.isArray(syncData.invitations))
          ? syncData.invitations
          : (await window.api?.invitationsFetch?.()) || [];

        const prevNotificationIds = prevNotificationIdsRef.current || [];
        const addedNotifications = notificationsData.filter(
          (n: any) => !prevNotificationIds.includes(n.id),
        );
        if (addedNotifications.length > 0 && prevNotificationIds.length > 0) {
          addedNotifications.forEach((n: any) => {
            if (!n.isRead) {
              toast(t('notification_prefix').replace('{title}', n.title));
            }
          });
        }

        const prevInvitationIds = prevInvRef.current || [];
        const addedInvitations = invitationsData.filter(
          (inv: any) => !prevInvitationIds.includes(inv.id),
        );
        if (addedInvitations.length > 0 && prevInvitationIds.length > 0) {
          addedInvitations.forEach((inv: any) => {
            const name = inv.inviterName || t('user_label');
            toast.success(
              t('new_invitation_msg')
                .replace('{name}', name)
                .replace('{instance}', inv.instanceName),
            );
          });
        }

        if (!cancelled) {
          prevNotificationIdsRef.current = notificationsData.map((d: any) => d.id);
          prevInvRef.current = invitationsData.map((d: any) => d.id);
          setUserNotifications(notificationsData);
          setInvitations(invitationsData);
        }
      } catch (error) {
        console.error("[Notifications] Sync error:", error);
      } finally {
        if (!cancelled) {
          setNotificationsLoading(false);
        }
      }
    };

    const getPollDelay = () =>
      typeof document !== "undefined" && document.visibilityState === "hidden"
        ? 120000
        : 30000;

    const scheduleNextPoll = () => {
      if (cancelled) return;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = setTimeout(async () => {
        await syncInbox();
        scheduleNextPoll();
      }, getPollDelay());
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncInbox();
        scheduleNextPoll();
      }
    };

    const checkExpiration = () => {
      if (session?.authType === "catid" && session.tokenExpiresAt) {
        if (Date.now() >= session.tokenExpiresAt) {
          // Log out but keep the account in the list so the user can sign in again.
          console.log("[Auth] Session expired, logging out...");
          setSession(null);
          window.api?.logout?.();
          toast.error(t('session_expired'));
        }
      }
    };

    syncInbox();
    checkExpiration();
    scheduleNextPoll();

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    expirationTimer = setInterval(checkExpiration, 10000);

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      if (expirationTimer) clearInterval(expirationTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [session, notificationRefreshTrigger, t]);

  const unreadCount = useMemo(() => {
    const notificationsUnread = userNotifications.filter(n => !n.isRead).length;
    return notificationsUnread + invitations.length;
  }, [userNotifications, invitations]);

  useEffect(() => {
    if (!window.api?.onDeepLinkAuthCallback) return;

    const cleanup = window.api.onDeepLinkAuthCallback(async ({ token }) => {
      console.log("[Auth] Received deep link auth token");
      const loadingId = toast.loading(t('logging_in'));

      try {
        const result = await window.api?.loginCatIDToken?.(token);
        if (result?.ok && result.session) {
          // Rust sends the provider as `type`; normalize to `authType`.
          const rawType = result.session.authType ?? result.session.type;
          if (rawType === "catid") {
            const deepLinkSession = { ...result.session, authType: "catid" } as AuthSession;
            addAccount(deepLinkSession);
            setSession(deepLinkSession);
          }
          toast.success(t('login_success'), { id: loadingId });
        } else {
          toast.error(result?.error || t('login_failed'), { id: loadingId });
        }
      } catch (error) {
        console.error("[Auth] Deep link login error:", error);
        toast.error(t('login_failed'), { id: loadingId });
      }
    });

    return cleanup;
  }, []);

  const handleAcceptInvitation = async (invitationId: string) => {
    setProcessingInvitationId(invitationId);
    try {
      const success = await window.api?.invitationsAccept?.(invitationId);
      if (success) {
        setInvitations(prev => prev.filter(inv => inv.id !== invitationId));
        toast.success(t('invitation_accepted'));
      }
    } catch (error) {
      console.error("[Invitations] Error accepting:", error);
      toast.error(t('invitation_accept_failed'));
    } finally {
      setProcessingInvitationId(null);
    }
  };

  const handleRejectInvitation = async (invitationId: string) => {
    setProcessingInvitationId(invitationId);
    try {
      const success = await window.api?.invitationsReject?.(invitationId);
      if (success) {
        setInvitations(prev => prev.filter(inv => inv.id !== invitationId));
        toast.success(t('invitation_rejected'));
      }
    } catch (error) {
      console.error("[Invitations] Error rejecting:", error);
      toast.error(t('invitation_reject_failed'));
    } finally {
      setProcessingInvitationId(null);
    }
  };

  useEffect(() => {
    const checkPostUpdate = async () => {
      if (import.meta.env.DEV) return;
      const currentVersion = await window.api?.getAppVersion?.();
      if (!currentVersion) return;

      if (sessionStorage.getItem("reality_update_shown")) {
        return;
      }

      let notifiedVersion = localStorage.getItem("reality_notified_version");
      if (!notifiedVersion) {
        notifiedVersion = localStorage.getItem("reality_last_version");
      }

      if (notifiedVersion === currentVersion) {
        return;
      }

      if (notifiedVersion && notifiedVersion !== currentVersion) {
        try {
          // Rust reads GitHub Releases, then the API on either domain.
          const data = await (window as any).api?.checkLatestVersion?.();
          if (data?.ok) {
            const changelogText = data.changelog || "";
            if (changelogText) {
              setChangelogData({
                version: currentVersion,
                changelog: changelogText
              });
              setChangelogModalOpen(true);
            }
          }
        } catch (fetchError) {
          console.log("[Changelog] Could not fetch changelog:", fetchError);
          setChangelogData({
            version: currentVersion,
            changelog: t('welcome_new_version')
          });
          setChangelogModalOpen(true);
        }

        sessionStorage.setItem("reality_update_shown", "true");
      }

      localStorage.setItem("reality_notified_version", currentVersion);
    };

    checkPostUpdate();
  }, []);


  useEffect(() => {
    if (!deviceCodePolling || !deviceCodeData) return;

    // One request at a time: after approval a poll runs the whole Xbox -> Minecraft ->
    // Reality chain, which can outlast the interval. An overlapping poll re-sent the
    // already-redeemed code, got "Session expired" and stopped the flow mid sign-in.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offProgress = window.api?.onMsLoginProgress?.((p: { stage: MicrosoftLoginStage }) => {
      if (!cancelled) setDeviceCodeStage(p.stage);
    });
    const fail = (message: string) => {
      setDeviceCodePolling(false);
      setDeviceCodeStage(null);
      setDeviceCodeError(message);
      setIsLinkingMicrosoft(false);
    };

    const poll = async () => {
      if (cancelled) return;
      if (Date.now() >= deviceCodeData.expiresAt) {
        fail(t('code_expired_retry'));
        return;
      }
      if (!window.api?.pollDeviceCodeAuth) return;
      let result: Awaited<ReturnType<typeof window.api.pollDeviceCodeAuth>> | null = null;
      try {
        result = await window.api.pollDeviceCodeAuth(deviceCodeData.deviceCode, isLinkingMicrosoft);
      } catch (error) {
        console.error("[Auth] Polling error:", error);
      }

      if (result?.status === "success" && result.session) {
        // The backend is signed in now; reflect it even if the dialog went away meanwhile.
        const newSession: AuthSession = {
          username: result.session.username,
          uuid: result.session.uuid,
          accessToken: result.session.accessToken,
          refreshToken: result.session.refreshToken,
          tokenExpiresAt: result.session.expiresIn ? Date.now() + (result.session.expiresIn * 1000) : undefined,
          apiToken: result.session.apiToken,
          apiTokenExpiresAt: result.session.apiTokenExpiresAt ? new Date(result.session.apiTokenExpiresAt).getTime() : undefined,
          catidLinked: !!result.session.catidLinked,
          authType: "microsoft",
          createdAt: Date.now(),
        };

        addAccount(newSession);
        setSession(newSession);

        setDeviceCodeModalOpen(false);
        setDeviceCodePolling(false);
        setDeviceCodeData(null);
        setDeviceCodeError(null);
        setDeviceCodeStage(null);
        setIsLinkingMicrosoft(false);

        if (result.linkSwitched) {
          toast.success(
            t('link_success') +
            ' ' +
            t('link_migrated_from').replace('{oldCatID}', String(result.oldCatID))
          );
        } else {
          toast.success(t('welcome_user').replace('{username}', newSession.username));
        }
        return;
      }
      if (cancelled) return;
      if (result?.status === "expired") {
        fail(result.error && result.error !== "expired" ? result.error : t('code_expired_retry'));
      } else if (result?.status === "error") {
        fail(result.error || t('error_occurred'));
      } else {
        // Pending, or a network hiccup: ask again.
        timer = setTimeout(poll, 5000);
      }
    };
    timer = setTimeout(poll, 5000);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      offProgress?.();
    };
  }, [deviceCodePolling, deviceCodeData, isLinkingMicrosoft]);

  // A new code (or none) starts the dialog over at the waiting step.
  useEffect(() => {
    setDeviceCodeStage(null);
  }, [deviceCodeData]);

  const retryDeviceCode = async () => {
    setDeviceCodeError(null);
    try {
      const result = await window.api?.startDeviceCodeAuth?.();
      if (!result?.ok || !result.deviceCode || !result.userCode) {
        setDeviceCodeError(result?.error || t('request_code_failed'));
        return;
      }
      setDeviceCodeData({
        deviceCode: result.deviceCode,
        userCode: result.userCode,
        verificationUri: result.verificationUri || "https://microsoft.com/link",
        expiresAt: Date.now() + ((result.expiresIn || 900) * 1000),
      });
      setDeviceCodePolling(true);
    } catch {
      setDeviceCodeError(t('request_code_failed'));
    }
  };

  const updateConfig = async (newConfig: Partial<LauncherConfig>) => {
    // A local-store failure (e.g. storage quota) must never stop the save to disk below.
    try {
      config.setConfig(newConfig);
    } catch (error) {
      console.error("[Config] Local store update failed:", error);
    }

    try {
      if (window.api?.setConfig) {
        const saved = await window.api.setConfig(newConfig);
        if (saved) config.setConfig(saved);
      }
      console.log("[Config] Saved config:", Object.keys(newConfig).join(", "));
    } catch (error) {
      console.error("[Config] Error saving:", error);
    }
  };

  const MINECRAFT_USERNAME_REGEX = /^[a-zA-Z0-9_]{2,16}$/;

  const handleCatIDLogin = async (username: string, password: string) => {
    try {
      if (!MINECRAFT_USERNAME_REGEX.test(username)) {
        toast.error(t('username_invalid_format'));
        return false;
      }

      if (!window.api?.loginCatID) {
        toast.error(t('catid_required_electron'));
        return false;
      }

      const toastId = toast.loading(t('loading'));
      const result = await window.api.loginCatID(username, password);
      toast.dismiss(toastId);

      // Backend returns the stored session as `account` (expiresAt already in ms).
      const account = result.account;
      if (!result.ok || !account) {
        toast.error(result.error || t('login_failed'));
        return false;
      }

      const newSession: AuthSession = {
        authType: "catid",
        username: account.username,
        uuid: account.uuid,
        accessToken: account.accessToken ?? undefined,
        apiToken: account.apiToken ?? undefined,
        tokenExpiresAt: account.expiresAt ?? undefined,
        avatarUrl: account.avatarUrl,
        avatarSource: account.avatarSource,
        createdAt: Date.now(),
      };

      addAccount(newSession);
      setSession(newSession);
      toast.success(t('welcome_user').replace('{username}', newSession.username));

      if (newSession.accessToken) {
        setAdminToken(newSession.accessToken);
        try {
          const adminCheck = await window.api?.checkAdminStatus(newSession.accessToken);
          if (adminCheck?.isAdmin) {
            setIsAdmin(true);
            console.log("[Admin] User is admin:", newSession.username);
            updateAccount({ ...newSession, isAdmin: true });
          }
        } catch (e) {
          console.log("[Admin] Could not check admin status");
        }
      }
      return true;
    } catch (error: any) {
      toast.error(error?.message || t('login_failed'));
      return false;
    }
  };

  const handleCatIDRegister = async () => {
    setIsRegistering(true);
    try {
      if (!MINECRAFT_USERNAME_REGEX.test(catIDRegisterData.username)) {
        toast.error(t('username_invalid_format'));
        return false;
      }

      if (!window.api?.registerCatID) {
        toast.error(t('register_required_electron'));
        return false;
      }

      const toastId = toast.loading(t('registering'));
      const result = await window.api.registerCatID(
        catIDRegisterData.username,
        catIDRegisterData.email,
        catIDRegisterData.password,
        catIDRegisterData.confirmPassword
      );
      toast.dismiss(toastId);

      if (!result.ok) {
        toast.error(result.error || t('register_failed'));
        return false;
      }

      if (result.requiresVerification && result.verifyToken) {
        setCatIDRegisterOpen(false);
        setVerificationWaiting(true);
        setVerificationToken(result.verifyToken);
        setVerificationEmail(catIDRegisterData.email);
        setVerificationExpiresAt(result.expiresAt ? new Date(result.expiresAt) : new Date(Date.now() + 3 * 60 * 1000));

        toast.success(t('verify_email_prompt'), { duration: 5000 });
        return true;
      }

      toast.success(t('register_success'));
      setCatIDRegisterOpen(false);
      setLoginDialogOpen(true);
      return true;
    } catch (error: any) {
      toast.error(error?.message || t('register_failed'));
      return false;
    } finally {
      setIsRegistering(false);
    }
  };

  useEffect(() => {
    if (!verificationWaiting || !verificationExpiresAt) return;

    const timeout = setTimeout(() => {
      if (verificationExpiresAt < new Date()) {
        setVerificationWaiting(false);
        setVerificationToken(null);
        toast.error(t('verification_expired_prompt'));
      }
    }, verificationExpiresAt.getTime() - Date.now() + 1000);

    return () => clearTimeout(timeout);
  }, [verificationWaiting, verificationExpiresAt]);

  const handleManualVerificationCheck = async () => {
    if (!verificationToken) return;

    const toastId = toast.loading(t('checking_status'));

    try {
      const result = await window.api?.checkRegistrationStatus?.(verificationToken);

      if (result?.status === "verified" && result.token) {
        toast.success(t('verification_success_login'), { id: toastId });
        setVerificationWaiting(false);
        setVerificationToken(null);

          if (result.user) {
            const session: AuthSession = {
            authType: "catid",
            username: result.user.username,
            uuid: `catid-${result.user.id}`,
            accessToken: result.token,
            createdAt: Date.now(),
          };
          addAccount(session);
          setSession(session);
          await window.api?.setActiveSession?.(session);
        }
      } else if (result?.status === "expired") {
        toast.error(t('verification_expired_prompt'), { id: toastId });
        setVerificationWaiting(false);
        setVerificationToken(null);
      } else {
        toast.error(t('email_not_verified_yet'), { id: toastId });
      }
    } catch (error) {
      console.error("[Verification] Error:", error);
      toast.error(t('verification_check_error'), { id: toastId });
    }
  };

  const selectAccount = async (selected: AuthSession) => {
    setAccountManagerOpen(false);

    // The remembered copies do not see tokens the backend renews. Without this, selecting an account
    // would put its old tokens back, and leaving one would lose its new ones.
    let account = selected;
    try {
      useAuthStore.getState().rememberLiveTokens(await window.api?.getSession?.());
      account = useAuthStore.getState().accounts.find((a) => isSameAccount(a, selected)) ?? selected;
    } catch (err) {
      console.error("[Auth] Failed to read the backend session:", err);
    }

    // Switch the backend first: pages refetch cloud data as soon as the UI session
    // changes, and would otherwise hit the previous (or no) backend session.
    try {
      await window.api?.setActiveSession?.(account);
    } catch (err) {
      console.error("[Auth] Failed to sync session with backend:", err);
    }

    const finalSession: AuthSession = account;
    setSession(finalSession);
    toast.success(t('switched_to_account').replace('{username}', account.username));

    if (finalSession.authType === "catid" && finalSession.accessToken) {
      setAdminToken(finalSession.accessToken);
      try {
        const adminCheck = await window.api?.checkAdminStatus(finalSession.accessToken);
        setIsAdmin(adminCheck?.isAdmin || false);
        if (adminCheck?.isAdmin) {
          console.log("[Admin] Switched to admin account:", finalSession.username);
          if (!finalSession.isAdmin) {
             updateAccount({ ...finalSession, isAdmin: true });
          }
        }
      } catch (e) {
        setIsAdmin(false);
        console.log("[Admin] Could not check admin status on account switch");
      }
    } else {
      setIsAdmin(false);
      setAdminToken(null);
    }
  };

  const removeAccountFromList = async (account: AuthSession) => {
    removeAccountAction(account.uuid, account.authType);
    if (session?.uuid === account.uuid && session?.authType === account.authType) {
      await window.api?.logout();
      setSession(null);
    }
    toast.success(t('account_deleted').replace('{username}', account.username));
  };

  const handleLogout = async () => {
    try {
      await window.api?.logout();
      setSession(null);
      setIsAdmin(false);
      setAdminToken(null);
      toast.success(t('logout_success'));
    } catch {
      toast.error(t('logout_failed'));
    }
  };

  const handleLinkCatID = async (username: string, password: string) => {
    const loader = toast.loading(t('loading'));
    try {
      if (!(window as any).api?.linkCatID) {
        toast.error(t('function_not_found_restart'), { id: loader });
        return;
      }

      const res = await (window as any).api.linkCatID(username, password);
      if (res?.ok) {
        if (res.linkSwitched) {
          toast.success(
            t('link_success') +
            ' ' +
            t('link_migrated_from').replace('{oldCatID}', String(res.oldCatID)),
            { id: loader, icon: '๐”' }
          );
        } else {
          toast.success(t('link_success'), { id: loader });
        }
        setLinkCatIDOpen(false);

        const updatedSession = await window.api?.getSession?.();
        if (updatedSession) {
          const rawType = (updatedSession as any).authType ?? (updatedSession as any).type;
          const linkedSession = {
            ...updatedSession,
            authType: rawType,
            catidLinked:
              rawType === "microsoft"
                ? true
                : (updatedSession as any).catidLinked,
          };
          setSession(linkedSession);
          updateAccount(linkedSession);
        }
      } else {
        toast.error(res?.error || t('link_failed'), { id: loader });
      }
    } catch {
      toast.error(t('error_occurred'), { id: loader });
    }
  };

  const handleBrowseJava = async () => {
    const path = await window.api?.browseJava();
    if (path) {
      updateConfig({ javaPath: path });
    }
  };

  const handleBrowseMinecraftDir = async () => {
    const path = await window.api?.browseDirectory(t('browse_minecraft_title'));
    if (!path) return;

    let targetPath = path;
    try {
      const isEmpty = await (window.api as any)?.checkDirEmpty?.(path);
      if (isEmpty === false) {
        const sep = path.endsWith('/') || path.endsWith('\\') ? '' : '/';
        const subPath = `${path}${sep}RealityLauncher`;
        const useSub = await new Promise<boolean>((resolve) => {
          handleShowConfirm({
            title: t('folder_not_empty_title'),
            message: t('folder_not_empty_msg', { path: subPath }),
            confirmText: t('folder_not_empty_confirm'),
            confirmColor: "#3b82f6",
            onConfirm: () => resolve(true),
            onClose: () => resolve(false),
          });
        });
        if (!useSub) return;
        targetPath = subPath;
      }
    } catch {
      // Directory check failed — fall through, the backend re-validates.
    }

    let lastPct = 0;
    const renderToast = () => (
      <div className="flex flex-col gap-2">
        <span className="text-sm">
          {t('moving_launcher_folder')}
          {lastPct > 0 && ` (${lastPct}%)`}
        </span>
        <div className="h-1 w-full bg-white/10 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 transition-all duration-300"
            style={{ width: `${lastPct}%` }}
          />
        </div>
        <button
          onClick={() => {
            (window.api as any)?.cancelMigrate?.();
          }}
          className="text-xs text-red-400 underline self-end"
        >
          {t('cancel')}
        </button>
      </div>
    );

    const toastId = toast.loading(renderToast());
    const unsubProgress = (window.api as any)?.onMigrateProgress?.((data: any) => {
      if (typeof data?.percent === 'number') {
        lastPct = data.percent;
        toast.loading(renderToast(), { id: toastId });
      }
    });
    const unsubCancelled = (window.api as any)?.onMigrateCancelled?.(() => {
      toast.error(t('migration_cancelled'), { id: toastId });
    });

    try {
      await (window.api as any)?.configMigrateMinecraftDir?.(targetPath);
      updateConfig({ minecraftDir: targetPath });
      toast.success(t('launcher_folder_moved'), { id: toastId });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : String(error),
        { id: toastId },
      );
    } finally {
      unsubProgress?.();
      unsubCancelled?.();
    }
  };

  const handleUnlink = (provider: "catid" | "microsoft") => {
    const isCatID = provider === "catid";
    setConfirmDialog({
      open: true,
      title: isCatID ? t('unlink_catid_title') : t('unlink_microsoft_title'),
      message: isCatID ? t('unlink_catid_msg') : t('unlink_microsoft_msg'),
      confirmText: t('unlink_confirm'),
      confirmColor: "#ef4444",
      onConfirm: async () => {
        try {
          const res = await window.api?.authUnlink(provider);
          if (res?.ok) {
            toast.success(t('unlink_success'));

            const updatedSession = (await window.api?.getSession()) ?? null;
            if (updatedSession) {
              const rawType = (updatedSession as any).authType ?? (updatedSession as any).type;
              setSession({ ...updatedSession, authType: rawType } as AuthSession);
            } else {
              setSession(null);
            }

            if (res.updatedAccount) {
              const rawAccType = (res.updatedAccount as any).authType ?? (res.updatedAccount as any).type;
              updateAccount({ ...res.updatedAccount, authType: rawAccType } as AuthSession);
            } else if (updatedSession) {
              const rawSessType = (updatedSession as any).authType ?? (updatedSession as any).type;
              updateAccount({ ...updatedSession, authType: rawSessType } as AuthSession);
            }
          } else {
            toast.error(res?.error || t('unlink_failed'));
          }
        } catch (err) {
          toast.error(t('error_occurred'));
        }
      }
    });
  };

  const handleLinkMicrosoft = async () => {
    console.log("[Auth] Link Microsoft clicked");
    if (window.api?.startDeviceCodeAuth) {
      try {
        const toastId = toast.loading(t('requesting_link_code'));
        const result = await window.api.startDeviceCodeAuth();
        toast.dismiss(toastId);

        if (!result.ok || !result.deviceCode || !result.userCode) {
          toast.error(result.error || t('request_code_failed'));
          return;
        }

        setDeviceCodeData({
          deviceCode: result.deviceCode,
          userCode: result.userCode,
          verificationUri: result.verificationUri || "https://microsoft.com/link",
          expiresAt: Date.now() + ((result.expiresIn || 900) * 1000),
        });
        setDeviceCodeError(null);
        setDeviceCodePolling(true);
        setDeviceCodeModalOpen(true);
        setIsLinkingMicrosoft(true);
      } catch (error) {
        toast.error(t('error_occurred'));
      }
    }
  };

  useEffect(() => {
    if (!visuals.rainbow) {
      document.documentElement.style.removeProperty('--secondary-color');
      return;
    }
    // JS on purpose: a CSS animation of this inherited root property restyles the
    // whole document every frame in WebKit; this timer restyles 10x/s and idles when hidden.
    let hue = 0;
    const interval = setInterval(() => {
      if (isPageHidden()) return;
      hue = (hue + 2) % 360;
      document.documentElement.style.setProperty('--secondary-color', `hsl(${hue}, 90%, 65%)`);
    }, 100);
    return () => {
      clearInterval(interval);
      document.documentElement.style.removeProperty('--secondary-color');
    };
  }, [visuals.rainbow]);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-perf-lite', visuals.lite);
    return () => document.documentElement.removeAttribute('data-perf-lite');
  }, [visuals.lite]);

  const stable = {
    setLoginDialogOpen: useStableCallback(setLoginDialogOpen),
    setAccountManagerOpen: useStableCallback(setAccountManagerOpen),
    setImportModpackOpen: useStableCallback(setImportModpackOpen),
    selectAccount: useStableCallback(selectAccount),
    removeAccountFromList: useStableCallback(removeAccountFromList),
    handleLinkMicrosoft: useStableCallback(handleLinkMicrosoft),
    retryDeviceCode: useStableCallback(retryDeviceCode),
    handleLogout: useStableCallback(handleLogout),
    updateConfig: useStableCallback(updateConfig),
    handleBrowseJava: useStableCallback(handleBrowseJava),
    handleBrowseMinecraftDir: useStableCallback(handleBrowseMinecraftDir),
    handleUnlink: useStableCallback(handleUnlink),
    handleCancelInstall: useStableCallback(handleCancelInstall),
    handleRepair: useStableCallback(handleRepair),
    handleCatIDLogin: useStableCallback(handleCatIDLogin),
    handleCatIDRegister: useStableCallback(handleCatIDRegister),
    handleManualVerificationCheck: useStableCallback(handleManualVerificationCheck),
    handleLinkCatID: useStableCallback(handleLinkCatID),
  };

  if (isLoading) return null;

  return (
    <div ref={rootRef} className="h-screen flex flex-col overflow-hidden bg-surface relative z-0" style={{ backgroundColor: colors.surface }}>
      {config.backgroundImage && (
        <div 
          className="absolute inset-0 -z-10 pointer-events-none bg-cover bg-center transition-all duration-500"
          style={{ 
            backgroundImage: `url(${config.backgroundImage})`,
            opacity: config.backgroundImageOpacity ?? 0.15 
          }}
        />
      )}
      <LauncherAppOverlays
        colors={colors}
        t={t}
        changelogModalOpen={changelogModalOpen}
        setChangelogModalOpen={setChangelogModalOpen}
        changelogData={changelogData}
        confirmDialog={confirmDialog}
        setConfirmDialog={setConfirmDialog}
        loginDialogOpen={loginDialogOpen}
        setLoginDialogOpen={stable.setLoginDialogOpen}
        catIDLoginOpen={catIDLoginOpen}
        setCatIDLoginOpen={setCatIDLoginOpen}
        deviceCodeModalOpen={deviceCodeModalOpen}
        setDeviceCodeModalOpen={setDeviceCodeModalOpen}
        deviceCodeData={deviceCodeData}
        setDeviceCodeData={setDeviceCodeData}
        setDeviceCodeError={setDeviceCodeError}
        setDeviceCodePolling={setDeviceCodePolling}
        deviceCodeStage={deviceCodeStage}
        deviceCodeError={deviceCodeError}
        retryDeviceCode={stable.retryDeviceCode}
        setIsLinkingMicrosoft={setIsLinkingMicrosoft}
        handleCatIDLogin={stable.handleCatIDLogin}
        catIDRegisterOpen={catIDRegisterOpen}
        setCatIDRegisterOpen={setCatIDRegisterOpen}
        catIDRegisterData={catIDRegisterData}
        setCatIDRegisterData={setCatIDRegisterData}
        isRegistering={isRegistering}
        handleCatIDRegister={stable.handleCatIDRegister}
        verificationWaiting={verificationWaiting}
        setVerificationWaiting={setVerificationWaiting}
        verificationEmail={verificationEmail}
        handleManualVerificationCheck={stable.handleManualVerificationCheck}
        setVerificationToken={setVerificationToken}
        forgotPasswordOpen={forgotPasswordOpen}
        setForgotPasswordOpen={setForgotPasswordOpen}
        forgotPasswordStep={forgotPasswordStep}
        setForgotPasswordStep={setForgotPasswordStep}
        forgotPasswordEmail={forgotPasswordEmail}
        setForgotPasswordEmail={setForgotPasswordEmail}
        forgotPasswordOtp={forgotPasswordOtp}
        setForgotPasswordOtp={setForgotPasswordOtp}
        forgotPasswordNewPassword={forgotPasswordNewPassword}
        setForgotPasswordNewPassword={setForgotPasswordNewPassword}
        forgotPasswordConfirmNewPassword={forgotPasswordConfirmNewPassword}
        setForgotPasswordConfirmNewPassword={setForgotPasswordConfirmNewPassword}
        isForgotPasswordLoading={isForgotPasswordLoading}
        setIsForgotPasswordLoading={setIsForgotPasswordLoading}
        linkCatIDOpen={linkCatIDOpen}
        setLinkCatIDOpen={setLinkCatIDOpen}
        showLinkPassword={showLinkPassword}
        setShowLinkPassword={setShowLinkPassword}
        handleLinkCatID={stable.handleLinkCatID}
        accountManagerOpen={accountManagerOpen}
        setAccountManagerOpen={stable.setAccountManagerOpen}
        accounts={accounts}
        session={session}
        selectAccount={stable.selectAccount}
        removeAccountFromList={stable.removeAccountFromList}
        importModpackOpen={importModpackOpen}
        setImportModpackOpen={stable.setImportModpackOpen}
        isDragging={isDragging}
        setIsDragging={setIsDragging}
      />

      <LauncherAppShell
        colors={colors}
        titleBarColors={titleBarColors}
        config={config}
        session={session}
        accounts={accounts}
        selectedInstance={selectedInstance}
        inboxOpen={inboxOpen}
        setInboxOpen={setInboxOpen}
        announcements={announcements}
        userNotifications={userNotifications}
        unreadCount={unreadCount}
        setInvitations={setInvitations}
        setServerRefreshTrigger={setServerRefreshTrigger}
        setNotificationRefreshTrigger={setNotificationRefreshTrigger}
        accountDropdownOpen={accountDropdownOpen}
        setAccountDropdownOpen={setAccountDropdownOpen}
        t={t}
        selectAccount={stable.selectAccount}
        removeAccountFromList={stable.removeAccountFromList}
        setLoginDialogOpen={stable.setLoginDialogOpen}
        setLinkCatIDOpen={setLinkCatIDOpen}
        handleLinkMicrosoft={stable.handleLinkMicrosoft}
        handleLogout={stable.handleLogout}
        updateConfig={stable.updateConfig}
        contentTab={contentTab}
        news={news}
        servers={servers}
        selectedServer={selectedServer}
        setSelectedServer={setSelectedServer}
        setSelectedInstance={setSelectedInstance}
        setActiveTab={setActiveTab}
        serverRefreshTrigger={serverRefreshTrigger}
        settingsTab={settingsTab}
        setSettingsTab={setSettingsTab}
        setImportModpackOpen={stable.setImportModpackOpen}
        handleShowConfirm={handleShowConfirm}
        handleBrowseJava={stable.handleBrowseJava}
        handleBrowseMinecraftDir={stable.handleBrowseMinecraftDir}
        handleUnlink={stable.handleUnlink}
        isAdmin={isAdmin}
        adminToken={adminToken}
        handleCancelInstall={stable.handleCancelInstall}
        handleRepair={stable.handleRepair}
      />
    </div>
  );
}

export default function LauncherApp() {
  const reducedMotion = useConfigStore((s) => effectiveVisuals(s).reducedMotion);
  return (
    <UIErrorBoundary>
      {/* "user": honour the OS reduce-motion setting app-wide (transforms/layout become
          instant, opacity fades stay). useMotionPreset() reads this same config. */}
      <MotionConfig reducedMotion={reducedMotion}>
        <PerfTab id="app">
          <LauncherAppContent />
        </PerfTab>
      </MotionConfig>
    </UIErrorBoundary>
  );
}

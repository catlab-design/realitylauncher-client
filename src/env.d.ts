/// <reference types="vite/client" />

type ColorTheme =
  | "yellow"
  | "purple"
  | "blue"
  | "green"
  | "red"
  | "orange"
  | "custom";
type LauncherCloseMode = "keep-open" | "hide-reopen" | "close";

interface LauncherConfig {
  username: string;
  selectedVersion: string;
  ramMB: number;
  javaPath?: string;
  minecraftDir?: string;
  theme: "dark" | "light" | "oled" | "auto";
  colorTheme: ColorTheme;
  language: "th" | "en";
  windowWidth: number;
  windowHeight: number;
  closeOnLaunch: LauncherCloseMode;
  downloadSpeedLimit: number;
  discordRPCEnabled: boolean;
  backgroundImage?: string;
  backgroundImageOpacity?: number;
  /** Absent until the player (or the startup default) sets it. */
  javaArguments?: string;
}

interface AuthSession {
  authType: "catid" | "microsoft";
  username: string;
  uuid: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenExpiresAt?: number;
  apiToken?: string;
  apiTokenExpiresAt?: number;
  catidLinked?: boolean;
  skinUrl?: string;
  avatarUrl?: string;
  avatarSource?: string;
}

interface HotswapOffer {
  instanceId: string;
  version: number;
  liveCount: number;
  restartCount: number;
  revoked?: boolean;
}

interface HotswapResultEvent {
  instanceId: string;
  version: number;
  outcome: "applied" | "restart" | "failed" | "healthy" | "refused" | "unknown";
  applied?: string[];
  restart?: string[];
  error?: string | null;
}

interface LauncherInfo {
  javaOK: boolean;
  runtime: string;
  minecraftDir: string;
}

/** A read of an instance log; text is censored by the backend. Times are epoch ms (0 = unknown). */
interface InstanceLogChunk {
  ok: boolean;
  content: string;
  size: number;
  modified?: number;
  created?: number;
}

interface LaunchResult {
  ok: boolean;
  message?: string;
}

interface ColorThemeInfo {
  primary: string;
  name: string;
}

interface GameInstance {
  id: string;
  name: string;
  icon?: string;
  minecraftVersion: string;
  loader: "vanilla" | "fabric" | "forge" | "neoforge" | "quilt";
  loaderVersion?: string;
  createdAt: string;
  lastPlayedAt?: string;
  totalPlayTime: number;
  gameDirectory: string;
}

interface CreateInstanceOptions {
  name: string;
  minecraftVersion: string;
  loader?: string;
  loaderVersion?: string;
  icon?: string;
  javaPath?: string;
  ramMB?: number;
}

interface UpdateInstanceOptions {
  name?: string;
  icon?: string;
  loader?: string;
  loaderVersion?: string;
  javaPath?: string;
  ramMB?: number;
  javaArguments?: string | null;
  jvmPreset?: import("./types/launcher").JvmPreset | null;
  autoUpdate?: boolean;
  banner?: string;
  lockedMods?: string[];
}

declare global {
  interface ImportMetaEnv {
    readonly VITE_PERF_BENCH?: string;
    readonly VITE_PERF_BENCH_EXIT?: string;
    readonly VITE_PERF_EXPERIMENT?: string;
    readonly VITE_PERF_LITE?: string;
  }

  interface Window {
    /** The start-up animation in index.html. */
    __splash?: {
      /** Settles when the logo is drawn. */
      drawn: Promise<void>;
      /** Turns white, runs `enlarge`, then fades to the page. Later calls do nothing. */
      open: (enlarge: () => Promise<void>, skipAnimation?: boolean) => Promise<void>;
    };
    api?: {
      
      getConfig: () => Promise<LauncherConfig>;
      setConfig: (config: Partial<LauncherConfig>) => Promise<LauncherConfig>;
      resetConfig: () => Promise<LauncherConfig>;
      configGetMinecraftDir: () => Promise<string>;
      configMigrateMinecraftDir: (newDir: string) => Promise<void>;
      cancelMigrate: () => Promise<boolean>;
      checkDirEmpty: (path: string) => Promise<boolean>;
      onMigrateProgress: (cb: (data: { phase: string; percent: number }) => void) => () => void;
      onMigrateCancelled: (cb: () => void) => () => void;
      onMsLoginProgress: (cb: (data: { stage: "xbox" | "minecraft" | "profile" | "reality" }) => void) => () => void;
      getColorThemes: () => Promise<Record<ColorTheme, ColorThemeInfo>>;
      
      logout: () => Promise<void>;
      getSession: () => Promise<AuthSession | null>;
      setActiveSession: (session: AuthSession) => Promise<AuthSession | null>;
      isLoggedIn: () => Promise<boolean>;
      forgotPassword: (
        email: string,
      ) => Promise<{ ok: boolean; message?: string; error?: string }>;
      resetPassword: (
        email: string,
        otp: string,
        newPassword: string,
      ) => Promise<{ ok: boolean; message?: string; error?: string }>;
      
      listVersions: () => Promise<string[]>;
      getLauncherInfo: () => Promise<LauncherInfo>;
      launchGame: (payload: {
        version: string;
        username: string;
        ramMB: number;
      }) => Promise<LaunchResult>;
      
      getPathForFile: (file: File) => string;
      openExternal: (url: string) => Promise<void>;
      getMinecraftDir: () => Promise<string>;
      getAppDataDir: () => Promise<string>;
      readLocalFileAsDataUrl: (filePath: string) => Promise<string | null>;
      
      browseJava: () => Promise<string | null>;
      browseDirectory: (title?: string) => Promise<string | null>;
      browseIcon: () => Promise<string | null>;
      validateJavaPath: (javaPath: string) => Promise<boolean>;
      openFolder: (folderPath: string) => Promise<void>;
      browseModpack: () => Promise<string | null>;
      importModpack: (
        filePath: string,
      ) => Promise<{ success: boolean; name: string; error?: string }>;
      detectJavaInstallations: () => Promise<string[]>;
      
      instanceListMods: (instanceId: string) => Promise<{
        ok: boolean;
        mods: any[];
        hasUncached?: boolean;
        error?: string;
      }>;
      instanceToggleMod: (
        instanceId: string,
        filename: string,
      ) => Promise<{
        ok: boolean;
        newFilename?: string;
        enabled?: boolean;
        error?: string;
      }>;
      instanceLockMods: (
        instanceId: string,
        filenames: string[],
        lock: boolean,
      ) => Promise<{
        ok: boolean;
        lockedMods?: string[];
        error?: string;
      }>;
      instanceDeleteMod: (
        instanceId: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceGetModMetadata: (
        instanceId: string,
        filename: string,
      ) => Promise<{
        ok: boolean;
        metadata?: {
          displayName?: string;
          author?: string;
          description?: string;
          icon?: string;
        };
        error?: string;
      }>;
      instanceListResourcepacks: (
        instanceId: string,
      ) => Promise<{ ok: boolean; items: any[]; error?: string }>;
      instanceListShaders: (
        instanceId: string,
      ) => Promise<{ ok: boolean; items: any[]; error?: string }>;
      instanceListDatapacks: (
        instanceId: string,
      ) => Promise<{ ok: boolean; items: any[]; error?: string }>;
      instanceToggleResourcepack: (
        instanceId: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceToggleShader: (
        instanceId: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceToggleDatapack: (
        instanceId: string,
        worldName: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceDeleteResourcepack: (
        instanceId: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceDeleteShader: (
        instanceId: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      instanceDeleteDatapack: (
        instanceId: string,
        worldName: string,
        filename: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      
      discordRPCSetEnabled: (enabled: boolean) => Promise<void>;
      discordRPCUpdate: (
        status:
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
          | "browsing_servers"
          | "picking_server",
        serverName?: string,
        serverIcon?: string,
        pingMs?: number,
      ) => Promise<void>;
      discordRPCIsConnected: () => Promise<boolean>;
      
      openAuthWindow: () => Promise<void>;
      closeAuthWindow: () => Promise<void>;
      onAuthCallback: (
        callback: (data: { token: string }) => void,
      ) => () => void;
      
      startDeviceCodeAuth: () => Promise<{
        ok: boolean;
        deviceCode?: string;
        userCode?: string;
        verificationUri?: string;
        expiresIn?: number;
        interval?: number;
        message?: string;
        error?: string;
      }>;
      pollDeviceCodeAuth: (
        deviceCode: string,
        isLinking?: boolean,
      ) => Promise<{
        status: "pending" | "success" | "error" | "expired";
        error?: string;
        linkSwitched?: boolean;
        oldCatID?: string | null;
        session?: {
          username: string;
          uuid: string;
          accessToken: string;
          refreshToken?: string;
          expiresIn?: number;
          apiToken?: string;
          
          
          
          apiTokenExpiresAt?: number | string;
          catidLinked?: boolean;
        };
      }>;

      loginCatID: (
        username: string,
        password: string,
      ) => Promise<{
        ok: boolean;
        // Mirrors Rust `Session` (auth.rs, camelCase); expiresAt is epoch ms.
        account?: {
          username: string;
          uuid: string;
          accessToken?: string | null;
          refreshToken?: string | null;
          apiToken?: string | null;
          expiresAt?: number | null;
          avatarUrl?: string;
          avatarSource?: string;
          authType: string;
        } | null;
        error?: string | null;
      }>;
      linkCatID: (
        username: string,
        password: string,
      ) => Promise<{
        ok: boolean;
        token?: string;
        linkSwitched?: boolean;
        oldCatID?: string | null;
        error?: string;
      }>;
      registerCatID: (
        username: string,
        email: string,
        password: string,
        confirmPassword?: string,
      ) => Promise<{
        ok: boolean;
        error?: string;
        message?: string;
        requiresVerification?: boolean;
        verifyToken?: string;
        expiresAt?: string;
        expiresInSeconds?: number;
      }>;
      checkRegistrationStatus: (token: string) => Promise<{
        status: "pending" | "verified" | "expired" | "not_found" | "error";
        message?: string;
        remainingSeconds?: number;
        token?: string;
        user?: {
          id: string;
          username: string;
          email: string;
        };
      }>;
      loginCatIDToken: (token: string) => Promise<{
        ok: boolean;
        session?: any;
        error?: string;
      }>;
      authUnlink: (provider: "catid" | "microsoft") => Promise<{
        ok: boolean;
        session?: AuthSession;
        updatedAccount?: AuthSession;
        message?: string;
        forceRelogin?: boolean;
        error?: string;
      }>;
      
      authRefreshToken: () => Promise<{
        ok: boolean;
        account?: AuthSession | null;
        error?: string;
      }>;
      authUpdateAvatarSource: (
        avatarSource: "catid_avatar" | "minecraft_skin",
      ) => Promise<{
        ok: boolean;
        session?: AuthSession | null;
        error?: string;
      }>;
      minecraftGetProfile: (options?: {
        forceRefresh?: boolean;
      }) => Promise<{
        ok: boolean;
        profile?: {
          id: string;
          name: string;
          skins: Array<{
            id: string;
            state: string;
            url: string;
            variant: string;
            alias?: string;
          }>;
          capes: any[];
          activeSkin?: {
            id: string;
            state: string;
            url: string;
            variant: string;
            alias?: string;
          } | null;
          skinUrl?: string | null;
          variant?: string;
        };
        requiresRelogin?: boolean;
        error?: string;
      }>;
      minecraftUploadSkin: (
        dataUrl: string,
        variant: "classic" | "slim",
        fileName?: string,
      ) => Promise<{
        ok: boolean;
        profile?: {
          id: string;
          name: string;
          skins: Array<{
            id: string;
            state: string;
            url: string;
            variant: string;
            alias?: string;
          }>;
          capes: any[];
          activeSkin?: {
            id: string;
            state: string;
            url: string;
            variant: string;
            alias?: string;
          } | null;
          skinUrl?: string | null;
          variant?: string;
        };
        message?: string;
        requiresRelogin?: boolean;
        error?: string;
      }>;
      /** Minecraft server-list status ping (src-tauri social::server_ping). */
      serverPing: (host: string, port?: number) => Promise<{
        online: boolean;
        host: string;
        port: number;
        players: { online: number; max: number; sample?: string[] } | null;
        /** Plain-text MOTD. */
        motd: string | null;
        /** Raw `description`: legacy section-sign string or chat component JSON. */
        motdRaw?: unknown;
        latency: number | null;
        version: string | null;
        protocol?: number | null;
        /** data:image/png;base64,... */
        favicon: string | null;
        error: string | null;
      }>;
      /** Entries of the instance's in-game multiplayer list (servers.dat), in order. */
      instanceSavedServers: (instanceId: string) => Promise<Array<{ name: string; ip: string; icon: string | null }>>;
      catskincGetConfig: (gameDirectory?: string) => Promise<{ ok: boolean; configured: boolean; ip: string; defaultIp?: string }>;
      catskincGetSelectedSkin: (gameDirectory?: string) => Promise<{
        ok: boolean;
        url?: string;
        mouthUrl?: string;
        slim?: boolean;
        error?: string;
      }>;
      catskincSaveConfig: (payload: { ip: string; gameDirectory?: string }) => Promise<{ ok: boolean; error?: string }>;
      catskincUploadSkin: (payload: {
        dataUrl: string;
        slim: boolean;
        mouthOpenDataUrl?: string;
        gameDirectory?: string;
      }) => Promise<{ ok: boolean; error?: string; message?: string }>;
      catskincClearAssets: (payload: {
        mode: "all" | "skin" | "mouth";
        gameDirectory?: string;
      }) => Promise<{ ok: boolean; error?: string; message?: string }>;
      
      windowMinimize: () => Promise<void>;
      windowMaximize: () => Promise<void>;
      windowClose: () => Promise<void>;
      devPerfReport: (report: unknown) => Promise<void>;
      windowIsMaximized: () => Promise<boolean>;
      windowSetMainMode: () => Promise<void>;
      
      modrinthSearch: (filters: {
        query?: string;
        projectType?: string;
        gameVersion?: string;
        loader?: string;
        limit?: number;
        offset?: number;
        sortBy?: string;
        facets?: string;
      }) => Promise<any>;
      modrinthGetProject: (idOrSlug: string) => Promise<any>;
      modrinthGetVersions: (idOrSlug: string) => Promise<any>;
      contentCheckUpdates: (instanceId: string, contentType: string, items: unknown[], minecraftVersion?: string, loader?: string) => Promise<boolean[]>;
      modrinthGetVersion: (versionId: string) => Promise<any>;
      modrinthDownload: (
        versionId: string,
      ) => Promise<{ ok: boolean; path?: string; error?: string }>;
      modrinthGetPopular: (limit?: number) => Promise<any>;
      modrinthGetGameVersions: () => Promise<
        { version: string; version_type: string }[]
      >;
      modrinthGetLoaders: () => Promise<{ name: string; icon: string }[]>;
      modrinthGetLoaderVersions: (
        loader: string,
        gameVersion: string,
      ) => Promise<string[]>;
      modrinthGetInstalled: () => Promise<any[]>;
      modrinthDeleteModpack: (modpackPath: string) => Promise<boolean>;
      launcherClearCache: () => Promise<{
        ok: boolean;
        launcher?: { ok: boolean; deletedFiles?: string[]; error?: string };
        modrinth?: { ok: boolean; error?: string };
        curseforge?: { ok: boolean; error?: string };
      }>;
      invalidateInstancesListCache: () => Promise<boolean>;
      
      curseforgeSearch: (filters: {
        query?: string;
        projectType?: string;
        gameVersion?: string;
        sortBy?: string;
        pageSize?: number;
        index?: number;
        modLoaderType?: string | number;
      }) => Promise<{
        data: Array<{
          id: number;
          name: string;
          slug: string;
          summary: string;
          downloadCount: number;
          logo: { url: string } | null;
          authors: { name: string }[];
          categories: { id: number; name: string }[];
          latestFiles: Array<{
            id: number;
            displayName: string;
            fileName: string;
            gameVersions: string[];
            releaseType: number;
          }>;
          dateCreated: string;
          dateModified: string;
          thumbsUpCount: number;
        }>;
        pagination: {
          index: number;
          pageSize: number;
          resultCount: number;
          totalCount: number;
        };
      }>;
      curseforgeGetProject: (
        projectId: number | string,
      ) => Promise<{ data: any }>;
      curseforgeGetDescription: (
        projectId: number | string,
      ) => Promise<{ data: string }>;
      curseforgeGetFiles: (
        projectId: number | string,
        gameVersion?: string,
      ) => Promise<{ data: any[] }>;
      curseforgeGetFile: (
        projectId: number | string,
        fileId: number | string,
      ) => Promise<{ data: any }>;
      curseforgeGetDownloadUrl: (
        projectId: number | string,
        fileId: number | string,
      ) => Promise<{ data: string }>;
      
      instancesList: (
        offset?: number,
        limit?: number,
      ) => Promise<GameInstance[]>;
      instancesCreate: (
        options: CreateInstanceOptions,
      ) => Promise<GameInstance>;


      instancesUpdate: (
        id: string,
        updates: UpdateInstanceOptions,
      ) => Promise<GameInstance | null>;
      instancesDelete: (id: string) => Promise<boolean>;
      instancesSetIcon: (
        id: string,
        iconData: string,
      ) => Promise<{ ok: boolean; error?: string | null }>;
      instancesDuplicate: (id: string) => Promise<GameInstance | null>;
      instancesOpenFolder: (id: string) => Promise<void>;
      instancesLaunch: (
        id: string,
        options?: { skipServerModSync?: boolean },
      ) => Promise<LaunchResult>;
      instanceJoin: (key: string) => Promise<{
        ok: boolean;
        message?: string;
        error?: string;
      }>;
      instanceLeave: (instanceId: string) => Promise<{
        ok: boolean;
        message?: string;
        error?: string;
      }>;
      instancesGetJoinedServers: () => Promise<{
        ok: boolean;
        data?: { owned: any[]; member: any[] };
        error?: string;
      }>;
      instancesCloudInstall: (id: string) => Promise<{
        ok: boolean;
        message?: string;
        error?: string;
      }>;
      instancesCloudSync: () => Promise<{
        ok: boolean;
        message?: string;
        error?: string;
      }>;
      
      isGameRunning: (instanceId?: string) => Promise<boolean>;
      hotswapApply: (instanceId: string, version: number) => Promise<void>;
      hotswapAgentState: (instanceId: string) => Promise<'idle' | 'ready' | 'applying' | 'busy-in-world' | null>;
      onHotswapOffer: (
        callback: (data: HotswapOffer) => void,
      ) => () => void;
      onHotswapResult: (
        callback: (data: HotswapResultEvent) => void,
      ) => () => void;
      boostSupported: (minecraftVersion: string, loader: string, loaderVersion?: string) => Promise<boolean>;
      boostPlan: (instanceId: string) => Promise<import("./types/launcher").BoostPlan>;
      instanceExportFiles: (instanceId: string) => Promise<import("./types/launcher").ExportNode[]>;
      browseExportPath: (name: string, format: import("./types/launcher").ExportFormat) => Promise<string | null>;
      instanceExport: (options: import("./types/launcher").ExportOptions) => Promise<import("./types/launcher").ExportResult>;
      instanceExportCancel: () => Promise<void>;
      onExportProgress: (
        callback: (data: { instanceId: string; done: number; total: number }) => void,
      ) => () => void;
      boostInstall: (instanceId: string) => Promise<number>;
      boostRemove: (instanceId: string) => Promise<import("./types/launcher").BoostRemoveResult>;
      onBoostProgress: (
        callback: (data: import("./types/launcher").BoostProgress) => void,
      ) => () => void;
      keybindBackupsList: (id: string) => Promise<import("./types/launcher").KeybindBackup[]>;
      keybindBackupCreate: (id: string) => Promise<import("./types/launcher").KeybindBackup | null>;
      keybindBackupRestore: (id: string, name: string) => Promise<void>;
      keybindBackupDelete: (id: string, name: string) => Promise<void>;
      killGame: (instanceId?: string) => Promise<boolean>;
      cancelLaunch: () => Promise<boolean>;
      instanceReadLatestLog: (instanceId: string) => Promise<InstanceLogChunk>;
      instanceTailLog: (instanceId: string, from: number) => Promise<InstanceLogChunk>;
      instanceTailLaunchLog: (instanceId: string, from: number) => Promise<InstanceLogChunk>;
      onGameStarted: (
        callback: (data: { instanceId: string; pid: number }) => void,
      ) => () => void;
      onGameStopped: (
        callback: (data: {
          instanceId: string;
          pid: number;
          code: number;
        }) => void,
      ) => () => void;
      
      contentDownloadToInstance: (options: {
        projectId: string;
        versionId: string;
        instanceId: string;
        contentType: string;
        contentSource?: "modrinth" | "curseforge";
      }) => Promise<{ ok: boolean; filename?: string; error?: string }>;
      onLaunchProgress: (
        callback: (data: {
          type: string;
          task?: string;
          current?: number;
          total?: number;
          percent?: number;
        }) => void,
      ) => () => void;
      onInstancesUpdated: (callback: () => void) => () => void;
      onDeepLinkJoinInstance: (callback: (key: string) => void) => () => void;
      onDeepLinkAuthCallback: (
        callback: (data: { token: string; username?: string }) => void,
      ) => () => void;
      
      modpackInstall: (
        mrpackPath: string,
      ) => Promise<{ ok: boolean; instanceId?: string; instance?: GameInstance; name?: string; error?: string; failedFiles?: string[] }>;
      modpackInstallFromModrinth: (
        versionId: string,
      ) => Promise<{ ok: boolean; instanceId?: string; instance?: GameInstance; name?: string; error?: string; failedFiles?: string[] }>;
      modpackInstallFromCurseforge: (
        projectId: string,
        fileId: string,
      ) => Promise<{ ok: boolean; instanceId?: string; instance?: GameInstance; name?: string; error?: string; failedFiles?: string[] }>;
      modpackCheckConflicts: (
        instanceId: string,
      ) => Promise<
        { type: string; file1: string; file2?: string; reason: string }[]
      >;
      modpackParseInfo: (mrpackPath: string) => Promise<any>;
      modpackCancelInstall: () => Promise<{ ok: boolean; error: string | null }>;
      onInstallProgress: (
        callback: (data: {
          type: string;
          task: string;
          current?: number;
          total?: number;
          percent?: number;
          filename?: string;
        }) => void,
      ) => () => void;
      onModpackInstallProgress: (
        callback: (data: {
          stage: string;
          message: string;
          percent: number;
          current?: number;
          total?: number;
        }) => void,
      ) => () => void;
      
      checkAdminStatus: (
        token: string,
      ) => Promise<{ isAdmin: boolean; username?: string }>;
      getAdminSettings: (
        token: string,
      ) => Promise<{ ok: boolean; settings?: any; error?: string }>;
      saveAdminSetting: (
        token: string,
        settingKey: string,
        value: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      getSystemInfo: () => Promise<{ apiUrl: string; version: string }>;
      
      getAdminUsers: (
        token: string,
        page?: number,
        limit?: number,
        search?: string,
      ) => Promise<{
        ok: boolean;
        users?: any[];
        pagination?: any;
        error?: string;
      }>;
      banUser: (
        token: string,
        userId: string,
        reason?: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      unbanUser: (
        token: string,
        userId: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      toggleUserAdmin: (
        token: string,
        userId: string,
      ) => Promise<{ ok: boolean; isAdmin?: boolean; error?: string }>;
      createUser: (
        token: string,
        userData: {
          email: string;
          catidUsername: string;
          password: string;
          isAdmin: boolean;
        },
      ) => Promise<{ ok: boolean; user?: any; error?: string }>;
      getUserDetails: (
        token: string,
        userId: string,
      ) => Promise<{
        ok: boolean;
        user?: any;
        sessions?: any[];
        error?: string;
      }>;
      instancesListFiles: (id: string) => Promise<{
        ok: boolean;
        files?: any[];
        error?: string;
      }>;
      isDevMode: () => Promise<boolean>;
      rendererReady: () => Promise<void>;
      linuxPerfTools: () => Promise<{ linux: boolean; mangohud: boolean; gamemode: boolean; wayland: boolean }>;
      checkForUpdates: () => Promise<void>;
      downloadUpdate: () => Promise<void>;
      installUpdate: (auto?: boolean) => Promise<void>;
      setInstallUpdateOnExit: (enabled: boolean) => Promise<void>;
      getAppVersion: () => Promise<string>;
      checkLatestVersion: () => Promise<{
        ok: boolean;
        current: string;
        latest?: string;
        updateAvailable?: boolean;
        releaseDate?: string;
        changelog?: string;
        downloadUrl?: string;
        error?: string;
      }>;
      onUpdateAvailable: (
        callback: (data: { version: string; releaseDate: string }) => void,
      ) => () => void;
      onUpdateProgress: (
        callback: (data: {
          percent: number;
          bytesPerSecond: number;
          transferred: number;
          total: number;
        }) => void,
      ) => () => void;
      onUpdateDownloaded: (
        callback: (data: { version: string; releaseDate: string }) => void,
      ) => () => void;
      onUpdateNotAvailable: (callback: () => void) => () => void;
      onUpdateError: (
        callback: (data: { message: string }) => void,
      ) => () => void;
      
      notificationsFetchAnnouncements: () => Promise<any[]>;
      notificationsFetchUser: () => Promise<any[]>;
      notificationsSync: () => Promise<{
        notifications: Array<{
          id: string;
          userId: string;
          type: string;
          title: string;
          message?: string | null;
          data?: string | null;
          actionUrl?: string | null;
          isRead: boolean;
          createdAt: string;
        }>;
        invitations: Array<{
          id: string;
          instanceId: string;
          instanceName: string;
          instanceIcon?: string | null;
          invitedBy: string;
          inviterName?: string | null;
          role: "member" | "admin";
          message?: string | null;
          status: "pending" | "accepted" | "rejected";
          createdAt: string;
        }>;
      }>;
      notificationsMarkRead: (notificationId: string) => Promise<boolean>;
      notificationsDelete: (notificationId: string) => Promise<boolean>;

      invitationsFetch: () => Promise<
        {
          id: string;
          instanceId: string;
          instanceName: string;
          instanceIcon?: string | null;
          invitedBy: string;
          inviterName?: string | null;
          role: "member" | "admin";
          message?: string | null;
          status: "pending" | "accepted" | "rejected";
          createdAt: string;
        }[]
      >;
      invitationsAccept: (invitationId: string) => Promise<boolean>;
      invitationsReject: (invitationId: string) => Promise<boolean>;
    };
  }
}

declare module "*.png" {
  const content: string;
  export default content;
}

declare module "*.svg" {
  const content: string;
  export default content;
}

declare module "*.jpg" {
  const content: string;
  export default content;
  }

declare module "*.jpeg" {
  const content: string;
  export default content;
}

declare module "*.mp3" {
  const content: string;
  export default content;
}

export {};

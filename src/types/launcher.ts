export type ColorTheme =
  | "yellow"
  | "purple"
  | "blue"
  | "green"
  | "red"
  | "orange"
  | "custom";

export type LauncherCloseMode = "keep-open" | "hide-reopen" | "close";

export interface AuthSession {
  authType: "catid" | "microsoft";
  username: string;
  uuid: string;
  minecraftUuid?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenExpiresAt?: number;
  createdAt?: number;
  skinUrl?: string;
  isAdmin?: boolean;
  apiToken?: string;
  apiTokenExpiresAt?: number;
  catidLinked?: boolean;
  avatarUrl?: string;
  avatarSource?: string;
}

export interface Server {
  id: string;
  name: string;
  version?: string;
  icon?: string;
  iconUrl?: string;
  image?: string;
  bannerUrl?: string;
  /** Looping banner video (MP4/WebM); bannerUrl is its poster. */
  bannerVideoUrl?: string | null;
  description?: string;
  websiteUrl?: string;
  socials?: string | null;
  richDescription?: string;
  playerCount?: number;
  maxPlayers?: number;
  address?: string;
  modpack?: string;
  status?: "online" | "offline";
  players?: { online: number; max: number };
  minecraftVersion?: string;
  loaderType?: string;
  loaderVersion?: string;
  storagePath?: string;
}

export interface NewsItem {
  id: string;
  title: string;
  content: string;
  date: string;
  type?: "update" | "event" | "announcement";
  image?: string;
  author?: string;
  tags?: string[];
}

export interface JavaInstallation {
  path: string;
  version: string;
  majorVersion: number;
  vendor?: string;
  isValid: boolean;
}

export interface JavaPaths {
  java8?: string;
  java17?: string;
  java21?: string;
  java25?: string;
}

export interface LauncherConfig {
  username: string;
  selectedVersion: string;
  ramMB: number;
  javaPath?: string;
  javaPaths?: JavaPaths;
  minecraftDir?: string;
  theme: "dark" | "light" | "oled" | "auto";
  colorTheme: ColorTheme;
  customColor?: string;
  language: "th" | "en";
  windowWidth: number;
  windowHeight: number;
  windowAuto: boolean;
  closeOnLaunch: LauncherCloseMode;
  downloadSpeedLimit: number;
  discordRPCEnabled: boolean;
  fullscreen: boolean;
  javaArguments: string;
  /** Absent: javaArguments from before presets decide. */
  jvmPreset?: JvmPreset;
  maxConcurrentDownloads: number;
  /** Linux only: run the game under `mangohud --dlsym`. */
  enableMangoHud?: boolean;
  /** Linux only: run the game under `gamemoderun`. */
  enableGameMode?: boolean;
  /** Linux Wayland sessions: run natively instead of through XWayland (launcher restart applies it to the launcher). */
  nativeWayland?: boolean;
  /** Never offer live pack updates on this PC. */
  disableHotswap?: boolean;
  /** Source of Java 21/25 for Settings › Java and automatic installs; Java 8/17 always come from Corretto. */
  javaProvider?: "corretto" | "graalvm";
  telemetryEnabled: boolean;
  autoUpdateEnabled: boolean;
  lastSeenVersion?: string;
  clickSoundEnabled: boolean;
  notificationSoundEnabled: boolean;
  rainbowMode: boolean;
  performanceMode?: boolean;
  textSize?: "normal" | "large" | "xlarge";
  backgroundImage?: string;
  backgroundImageOpacity?: number;
}

export interface LauncherInfo {
  javaOK: boolean;
  runtime: string;
  minecraftDir: string;
}

export interface LaunchResult {
  ok: boolean;
  message?: string;
}

export interface ColorThemeInfo {
  primary: string;
  name: string;
}

export type LoaderType = "vanilla" | "fabric" | "forge" | "neoforge" | "quilt";

export interface KeybindBackup {
  name: string;
  createdAt: number;
  reason: 'manual' | 'before-repair' | 'before-restore';
  keyCount: number;
}

export type BoostBlockReason =
  | { code: 'unsupported' | 'server-pack' | 'game-running' }
  | { code: 'loader-too-old'; needs: string }
  | { code: 'conflict'; name: string; rule: string }
  | { code: 'rejected-by'; name: string; modName: string }
  | { code: 'version-unknown'; name: string };

export interface BoostMod {
  id: string;
  name: string;
  version: string;
  state: 'add' | 'present' | 'disabled';
}

export interface BoostPlan {
  blocked: BoostBlockReason | null;
  installedCount: number;
  mods: BoostMod[];
}

export interface BoostRemoveResult {
  removed: number;
  kept: string[];
}

export interface BoostProgress {
  instanceId: string;
  done: number;
  total: number;
}

export interface GameInstance {
  id: string;
  name: string;
  icon?: string;
  minecraftVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  createdAt: string;
  lastPlayedAt?: string;
  totalPlayTime: number;
  javaPath?: string;
  ramMB?: number;
  javaArguments?: string | null;
  /** null asks the backend to follow the launcher setting again. */
  jvmPreset?: JvmPreset | null;
  gameDirectory: string;
  modpackId?: string;
  modpackVersionId?: string;
  cloudId?: string;
  autoUpdate?: boolean;
  banner?: string;
  lockedMods?: string[];
}

export interface CreateInstanceOptions {
  name: string;
  minecraftVersion: string;
  loader?: LoaderType;
  loaderVersion?: string;
  icon?: string;
}

export interface UpdateInstanceOptions {
  name?: string;
  description?: string;
  richDescription?: string;
  icon?: string;
  loader?: LoaderType;
  loaderVersion?: string;
  javaPath?: string;
  ramMB?: number;
  javaArguments?: string;
  autoUpdate?: boolean;
  banner?: string;
}

export interface InstallProgress {
  type?: string;
  task?: string;
  stage?: string;
  message?: string;
  filename?: string;
  current?: number;
  total?: number;
  percent?: number;
}

export type JvmPreset = 'standard' | 'smooth' | 'throughput' | 'custom';

export type ExportFormat = 'rlpack' | 'mrpack' | 'zip';

export interface ExportNode {
  name: string;
  path: string;
  type: 'directory' | 'file';
  size: number;
  /** Selected when the dialog opens. */
  ticked: boolean;
  children?: ExportNode[];
}

export interface ExportOptions {
  instanceId: string;
  format: ExportFormat;
  paths: string[];
  destination: string;
  name: string;
  version: string;
}

export interface ExportResult {
  size: number;
  linked: number;
  offline: boolean;
}

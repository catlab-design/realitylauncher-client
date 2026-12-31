import type { CSSProperties, Dispatch, SetStateAction } from "react";
import { AnimatePresence, motion } from "framer-motion";

import { NotificationInbox } from "./ui/NotificationInbox";
import { AppVersionBadge } from "./ui/AppVersionBadge";
import { MCHead } from "./ui/MCHead";
import { Icons } from "./ui/Icons";
import microsoftIcon from "../assets/microsoft_icon.svg";
import rIcon from "../assets/r.svg";
import type { AuthSession, GameInstance, LauncherConfig } from "../types/launcher";
import type { TranslationKey } from "../i18n/translations";
import { playClick } from "../lib/sounds";
import { useMotionPreset } from "../lib/motion";

interface LauncherPalette {
  primary: string;
  primaryContainer: string;
  secondary: string;
  surface: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
}

interface TitleBarColors {
  background: string;
  text: string;
  muted: string;
  active: string;
  accent: string;
  dotRing: string;
  versionBg: string;
  versionText: string;
}

interface LauncherAppTitleBarProps {
  colors: LauncherPalette;
  titleBarColors: TitleBarColors;
  config: LauncherConfig;
  session: AuthSession | null;
  accounts: AuthSession[];
  selectedInstance: GameInstance | null;
  inboxOpen: boolean;
  setInboxOpen: Dispatch<SetStateAction<boolean>>;
  announcements: any[];
  userNotifications: any[];
  unreadCount: number;
  setInvitations: Dispatch<SetStateAction<any[]>>;
  setServerRefreshTrigger: Dispatch<SetStateAction<number>>;
  setNotificationRefreshTrigger: Dispatch<SetStateAction<number>>;
  accountDropdownOpen: boolean;
  setAccountDropdownOpen: Dispatch<SetStateAction<boolean>>;
  t: (key: TranslationKey, params?: Record<string, any>) => string;
  selectAccount: (account: AuthSession) => void | Promise<void>;
  removeAccountFromList: (account: AuthSession) => void | Promise<void>;
  setLoginDialogOpen: (open: boolean) => void;
  setLinkCatIDOpen: Dispatch<SetStateAction<boolean>>;
  handleLinkMicrosoft: () => void | Promise<void>;
  handleLogout: () => void | Promise<void>;
  updateConfig: (newConfig: Partial<LauncherConfig>) => void | Promise<void>;
}

export function LauncherAppTitleBar({
  colors,
  titleBarColors,
  config,
  session,
  accounts,
  selectedInstance,
  inboxOpen,
  setInboxOpen,
  announcements,
  userNotifications,
  unreadCount,
  setInvitations,
  setServerRefreshTrigger,
  setNotificationRefreshTrigger,
  accountDropdownOpen,
  setAccountDropdownOpen,
  t,
  selectAccount,
  removeAccountFromList,
  setLoginDialogOpen,
  setLinkCatIDOpen,
  handleLinkMicrosoft,
  handleLogout,
  updateConfig,
}: LauncherAppTitleBarProps) {
  const m = useMotionPreset();
  return (
    <header
      data-tauri-drag-region
      className="h-10 flex items-center justify-between pr-0 drag-region"
      style={{
        background: titleBarColors.background,
      }}
    >
      <div className="flex items-center h-full">
        <div
          className="pl-4 pr-1 h-full flex items-center justify-center no-drag"
        >
          <img
            src={rIcon}
            alt="Logo"
            className="w-8 h-8 object-contain select-none"
            draggable={false}
            style={{ WebkitUserDrag: "none" } as CSSProperties}
          />
        </div>

        <div className="flex items-center gap-2 pl-4">
          <h1
            className="text-[18px] leading-none font-bold"
            style={{
              fontFamily: "'Kanit', sans-serif",
              color: titleBarColors.text,
            }}
          >
            Reality
          </h1>
          <AppVersionBadge
            colors={colors}
            className="px-0! py-0! text-[13px] font-medium tabular-nums self-end mb-px"
            bgColor="transparent"
            textColor={titleBarColors.muted}
          />
        </div>
      </div>

      <div
        className="fixed top-0 right-36 h-10 flex items-center gap-2 pr-2 no-drag"
        style={{ zIndex: 99, pointerEvents: "auto" }}
      >

        {session && (
          <div className="relative">
            <button
              onClick={() => setInboxOpen(!inboxOpen)}
              className="w-8 h-8 rounded-full flex items-center justify-center transition-all hover:scale-110 hover:bg-white/10 relative"
              style={{
                color: titleBarColors.muted,
                backgroundColor: inboxOpen ? titleBarColors.active : "transparent",
              }}
              title={t("news_and_notifications")}
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                />
              </svg>
              {unreadCount > 0 && (
                <span
                  className="absolute -top-1.5 -right-1.5 text-[13px] font-black pointer-events-none select-none"
                  style={{
                    color: "#000000",
                    textShadow: "0 0 2px rgba(255,255,255,0.7)",
                  }}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
            <NotificationInbox
              isOpen={inboxOpen}
              onClose={() => setInboxOpen(false)}
              announcements={announcements}
              notifications={userNotifications}
              colors={colors}
              isFullscreen={config.fullscreen}
              onInvitationAccepted={() => {
                if (window.api?.notificationsSync) {
                  window.api.notificationsSync().then((data) => {
                    if (data?.invitations) setInvitations(data.invitations);
                  });
                } else if (window.api?.invitationsFetch) {
                  window.api.invitationsFetch().then(setInvitations);
                }
                setServerRefreshTrigger((prev) => prev + 1);
              }}
              onNotificationChanged={() =>
                setNotificationRefreshTrigger((prev) => prev + 1)
              }
            />
          </div>
        )}

        <div className="relative">
          <button
            onClick={() => setAccountDropdownOpen(!accountDropdownOpen)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm transition-all hover:scale-105 hover:bg-white/10"
            style={{
              color: titleBarColors.text,
              backgroundColor: accountDropdownOpen
                ? titleBarColors.active
                : "transparent",
            }}
          >
            {session ? (
              <MCHead username={session.username} size={22} className="rounded-full" />
            ) : (
              <Icons.Person className="w-4 h-4" />
            )}
            {session?.username || "Account"}
            {session?.isAdmin ? (
              <span
                className="inline-flex items-center justify-center w-4 h-4 rounded-full"
                style={{ backgroundColor: "#fbbf24" }}
              >
                <Icons.Check className="w-3 h-3 text-gray-900" />
              </span>
            ) : session?.authType === "catid" ? (
              <span
                className="inline-flex items-center justify-center w-4 h-4 rounded-full"
                style={{ backgroundColor: "#3b82f6" }}
              >
                <Icons.Check className="w-3 h-3 text-white" />
              </span>
            ) : session?.authType === "microsoft" ? (
              <>
                <img
                  src={microsoftIcon}
                  alt="Microsoft"
                  className="w-5 h-5"
                />
                {session.catidLinked && (
                  <span
                    title={t("linked_with_catid")}
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full"
                    style={{ backgroundColor: "#fbbf24" }}
                  >
                    <Icons.Check className="w-3 h-3 text-white" />
                  </span>
                )}
              </>
            ) : null}
            <svg
              className={`w-3 h-3 transition-transform ${accountDropdownOpen ? "rotate-180" : ""}`}
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>

          <AnimatePresence>
          {accountDropdownOpen && (
            <motion.div
              key="account-dropdown"
              className="absolute top-full right-0 mt-2 w-72 rounded-xl p-2 z-50"
              style={{
                backgroundColor: colors.surface,
                border: `1px solid ${colors.outlineVariant}`,
              }}
              variants={m.popover("bottom-end")}
              {...m.states}
            >
              {accounts.length > 0 ? (
                accounts.map((account, index) => {
                  const current = session?.username === account.username;
                  const type =
                    account.authType === "microsoft"
                      ? "Microsoft"
                      : account.authType === "catid"
                        ? "CatID"
                        : "Offline";
                  return (
                    <div
                      key={`${account.authType}-${account.username}-${index}`}
                      className={`group flex items-center gap-3 p-2.5 rounded-lg cursor-pointer transition-colors ${current ? "" : "hover:bg-gray-500/10"}`}
                      style={{ backgroundColor: current ? colors.surfaceContainerHighest : undefined }}
                      onClick={() => {
                        void selectAccount(account);
                        setAccountDropdownOpen(false);
                      }}
                    >
                      <MCHead username={account.username} size={40} className="rounded-md" />
                      <div className="flex-1 min-w-0">
                        <div className="text-base font-semibold truncate" style={{ color: colors.onSurface }}>
                          {account.username}
                        </div>
                        <div className="text-[13px] truncate" style={{ color: colors.onSurfaceVariant }}>
                          {type}
                          {account.authType === "microsoft" && account.catidLinked ? ` + CatID` : ""}
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeAccountFromList(account);
                        }}
                        className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500/15 hover:text-red-600"
                        style={{ color: colors.onSurfaceVariant }}
                        aria-label={`${t("delete" as any)} ${account.username}`}
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                        </svg>
                      </button>
                      {current && (
                        <Icons.Check className="w-5 h-5 shrink-0 group-hover:hidden -ml-11 mr-1.5" style={{ color: colors.onSurface }} />
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="text-sm text-center py-3" style={{ color: colors.onSurfaceVariant }}>
                  {t("no_accounts_yet")}
                </p>
              )}

              <div className="h-px my-2" style={{ backgroundColor: colors.outlineVariant }} />

              <button
                onClick={() => {
                  setAccountDropdownOpen(false);
                  setLoginDialogOpen(true);
                }}
                className="w-full h-11 flex items-center gap-3 px-3 rounded-lg text-left text-[15px] font-medium transition-colors hover:bg-gray-500/10"
                style={{ color: colors.onSurface }}
              >
                <Icons.UserPlus className="w-5 h-5" style={{ color: colors.onSurfaceVariant }} />
                {t("add_account")}
              </button>

              {session && session.authType === "microsoft" && !session.catidLinked && (
                <button
                  onClick={() => {
                    setAccountDropdownOpen(false);
                    setLinkCatIDOpen(true);
                  }}
                  className="w-full h-11 flex items-center gap-3 px-3 rounded-lg text-left text-[15px] font-medium transition-colors hover:bg-gray-500/10"
                  style={{ color: colors.onSurface }}
                >
                  <Icons.Check className="w-5 h-5" style={{ color: colors.onSurfaceVariant }} />
                  {t("link_catid")}
                </button>
              )}

              {session && session.authType === "catid" && (
                <button
                  onClick={async () => {
                    playClick();
                    setAccountDropdownOpen(false);
                    await handleLinkMicrosoft();
                  }}
                  className="w-full h-11 flex items-center gap-3 px-3 rounded-lg text-left text-[15px] font-medium transition-colors hover:bg-gray-500/10"
                  style={{ color: colors.onSurface }}
                >
                  <img src={microsoftIcon} alt="" className="w-5 h-5" />
                  {t("link_microsoft")}
                </button>
              )}

              <button
                onClick={() => {
                  playClick();
                  void handleLogout();
                  setAccountDropdownOpen(false);
                }}
                className="w-full h-11 flex items-center gap-3 px-3 rounded-lg text-left text-[15px] font-medium transition-colors hover:bg-gray-500/10"
                style={{ color: colors.onSurface }}
              >
                <Icons.Logout className="w-5 h-5" style={{ color: colors.onSurfaceVariant }} />
                {t("logout")}
              </button>
            </motion.div>
          )}
          </AnimatePresence>

          {accountDropdownOpen && (
            <div
              className="fixed inset-0 z-40"
              onClick={() => setAccountDropdownOpen(false)}
            />
          )}
        </div>

        <div
          className="fixed top-0 right-0 flex items-center gap-0 no-drag"
          style={{ pointerEvents: "auto", zIndex: 100 }}
        >
          <button
            onClick={() => window.api?.windowMinimize()}
            className="w-12 h-10 flex items-center justify-center transition-all hover:bg-white/10"
            style={{ color: titleBarColors.muted }}
            title={t("minimize")}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 13H5v-2h14v2z" />
            </svg>
          </button>
          <button
            onClick={async () => {
              await window.api?.windowMaximize();
              const isMaximized = await window.api?.windowIsMaximized?.();
              await updateConfig({ fullscreen: isMaximized ?? false });
            }}
            className="w-12 h-10 flex items-center justify-center transition-all hover:bg-white/10"
            style={{
              color: config.fullscreen
                ? titleBarColors.accent
                : titleBarColors.muted,
            }}
            title={config.fullscreen ? t("restore") : t("maximize")}
          >
            {config.fullscreen ? (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V5h14v14z" />
              </svg>
            )}
          </button>
          <button
            onClick={() => window.api?.windowClose()}
            className="w-12 h-10 flex items-center justify-center transition-all hover:bg-red-500 hover:text-white!"
            style={{ color: titleBarColors.muted }}
            title={t("close")}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}

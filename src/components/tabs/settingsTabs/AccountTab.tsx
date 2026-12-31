import { useState, useEffect, type ReactNode } from "react";
import type { AuthSession, LauncherConfig } from "../../../types/launcher";
import { Icons } from "../../ui/Icons";
import { MCHead } from "../../ui/MCHead";
import microsoftIcon from "../../../assets/microsoft_icon.svg";
import { useTranslation } from "../../../hooks/useTranslation";
import { useAuthStore } from "../../../store/authStore";
import { toast } from "react-hot-toast";
import { SettingsPage, buttonClass, buttonStyle, primaryButtonStyle } from "./SettingsUI";

export interface SettingsTabProps {
    config: LauncherConfig;
    updateConfig: (newConfig: Partial<LauncherConfig>) => void;
    colors: any;
}

export interface AccountTabProps extends SettingsTabProps {
    session: AuthSession | null;
    accounts: AuthSession[];
    handleLogout: () => void;
    selectAccount: (account: AuthSession) => void;
    removeAccount: (account: AuthSession) => void;
    setLoginDialogOpen: (open: boolean) => void;
    handleUnlink: (provider: "catid" | "microsoft") => void;
    setLinkCatIDOpen: (open: boolean) => void;
    onLinkMicrosoft: () => void;
}

export function AccountTab({
    config,
    colors,
    session,
    accounts,
    handleLogout,
    selectAccount,
    removeAccount,
    setLoginDialogOpen,
    handleUnlink,
    setLinkCatIDOpen,
    onLinkMicrosoft,
}: AccountTabProps) {
    const updateAccount = useAuthStore((s) => s.updateAccount);
    const [isUpdatingAvatarSource, setIsUpdatingAvatarSource] = useState(false);

    const handleAvatarSourceChange = async (source: "catid_avatar" | "minecraft_skin") => {
        if (!session || !window.api?.authUpdateAvatarSource) return;
        const isLinked = session.authType === "catid" ? !!session.minecraftUuid : !!session.catidLinked;
        if (!isLinked) return;
        setIsUpdatingAvatarSource(true);
        const toastId = toast.loading(t('saving') || "กำลังบันทึก...");
        try {
            const result = await window.api.authUpdateAvatarSource(source);
            toast.dismiss(toastId);
            if (result.ok && result.session) {
                
                
                
                
                
                
                updateAccount({
                    ...session,
                    avatarSource: source,
                    avatarUrl: result.session.avatarUrl ?? session.avatarUrl,
                });
                toast.success(t('save_success') || "บันทึกสำเร็จ");
                
                
                window.dispatchEvent(new CustomEvent("minecraft-skin-updated", { detail: { username: session.username } }));
            } else {
                toast.error(result.error || "เกิดข้อผิดพลาด");
            }
        } catch (error: any) {
            toast.dismiss(toastId);
            toast.error(error?.message || "เกิดข้อผิดพลาด");
        } finally {
            setIsUpdatingAvatarSource(false);
        }
    };

    const { t, language } = useTranslation(config.language);

    const avatarSourcePicker = session && (
        <AvatarSourcePicker
            value={session.avatarSource === "minecraft_skin" ? "minecraft_skin" : "catid_avatar"}
            disabled={isUpdatingAvatarSource}
            onSelect={handleAvatarSourceChange}
            colors={colors}
            t={t}
        />
    );

    const typeLabel = (a: AuthSession) => a.authType === "microsoft"
        ? (a.catidLinked ? t('catid_and_microsoft_account') : t('microsoft_account'))
        : a.authType === "catid" ? t('catid_account') : t('user_account');
    const hasCatid = session && (session.authType === "catid" || !!session.catidLinked);
    const hasMicrosoft = session && (session.authType === "microsoft" || !!session.minecraftUuid);
    const line = { borderColor: colors.outlineVariant };
    const connected = <span style={{ color: "#16a34a" }}>{t('account_connected')}</span>;
    const notConnected = <span style={{ color: colors.onSurfaceVariant }}>{t('account_not_connected')}</span>;

    return (
        <SettingsPage title={t('user_account')} colors={colors}>
            {/* No cards: who you are, then what is linked to it, split by hairlines. */}
            {session ? (
                <div>
                    <div className="flex items-center gap-5 pb-5">
                        <MCHead username={session.username} size={88} className="rounded-md shrink-0" />
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-4xl font-bold leading-tight" style={{ color: colors.onSurface }}>
                                <span className="truncate">{session.username}</span>
                                <AccountBadges account={session} />
                            </div>
                            <p className="text-[15px]" style={{ color: colors.onSurfaceVariant }}>{typeLabel(session)}</p>
                            {(session.authType === "catid" || (session.authType === "microsoft" && session.apiToken)) && (
                                <SessionTimer session={session} t={t} colors={colors} language={language} />
                            )}
                        </div>
                    </div>
                    {(session.authType === "catid" || session.authType === "microsoft") && (
                        <>
                            <AccountRow label="Microsoft" line={line} colors={colors} status={hasMicrosoft ? connected : notConnected}>
                                {!hasMicrosoft && (
                                    <button onClick={onLinkMicrosoft} className={buttonClass} style={primaryButtonStyle(colors)}>{t('link_microsoft')}</button>
                                )}
                            </AccountRow>
                            <AccountRow label="CatID" line={line} colors={colors} status={hasCatid ? connected : notConnected}>
                                {session.authType === "microsoft" && (session.catidLinked
                                    ? <button onClick={() => handleUnlink("catid")} className={buttonClass} style={buttonStyle(colors)}>{t('unlink_catid')}</button>
                                    : <button onClick={() => setLinkCatIDOpen(true)} className={buttonClass} style={primaryButtonStyle(colors)}>{t('link_catid')}</button>
                                )}
                            </AccountRow>
                        </>
                    )}
                    {hasCatid && hasMicrosoft && (
                        <AccountRow label={t('avatar_display')} line={line} colors={colors}>{avatarSourcePicker}</AccountRow>
                    )}
                </div>
            ) : (
                <p className="text-base font-medium" style={{ color: colors.onSurfaceVariant }}>{t('not_logged_in')}</p>
            )}

            <section>
                <h4 className="mb-2 text-sm font-bold" style={{ color: colors.onSurfaceVariant }}>{t('account_list')} ({accounts.length})</h4>
                <div className="max-h-80 overflow-y-auto">
                    {accounts.map((account) => {
                        const isActive = account.uuid === session?.uuid;
                        const expired = account.authType === "catid"
                            && Date.now() > ((account as any).createdAt || Date.now()) + 7 * 24 * 60 * 60 * 1000;
                        return (
                            <div
                                key={account.uuid}
                                onClick={() => selectAccount(account)}
                                className="flex min-h-14 cursor-pointer items-center gap-3 border-t px-1 transition-colors hover:bg-black/5"
                                style={line}
                            >
                                <MCHead username={account.username} size={32} className="rounded-md shrink-0" />
                                <div className="flex w-44 min-w-0 items-center gap-1.5 text-[15px] font-semibold" style={{ color: colors.onSurface }}>
                                    <span className="truncate">{account.username}</span>
                                    <AccountBadges account={account} />
                                </div>
                                <span className="min-w-0 flex-1 truncate text-[15px]" style={{ color: colors.onSurface }}>{typeLabel(account)}</span>
                                {expired && <span className="text-sm font-semibold" style={{ color: "#ef4444" }}>{t('expired')}</span>}
                                {isActive ? (
                                    <span className="text-sm font-bold" style={{ color: "#16a34a" }}>✓ {t('account_in_use')}</span>
                                ) : (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            removeAccount(account);
                                        }}
                                        className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors hover:bg-red-500 hover:text-white"
                                        style={{ color: colors.onSurfaceVariant }}
                                    >
                                        <i className="fa-solid fa-trash text-sm"></i>
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
                <button
                    onClick={() => setLoginDialogOpen(true)}
                    className="flex w-full items-center gap-2 border-t px-1 pt-3.5 text-[15px] font-bold transition-opacity hover:opacity-70"
                    style={{ ...line, color: colors.onSurface }}
                >
                    <i className="fa-solid fa-plus"></i>
                    {t('add_new_account')}
                </button>
            </section>

            {session && (
                <div className="flex justify-end border-t pt-4" style={line}>
                    <button onClick={handleLogout} className={buttonClass} style={{ ...buttonStyle(colors), color: "#ef4444" }}>
                        <i className="fa-solid fa-right-from-bracket text-sm"></i>
                        {t('logout')}
                    </button>
                </div>
            )}
        </SettingsPage>
    );
}

function AccountBadges({ account }: { account: AuthSession }) {
    const check = (background: string, color = "text-white") => (
        <span className="inline-flex items-center justify-center w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: background }}>
            <Icons.Check className={`w-3 h-3 ${color}`} />
        </span>
    );
    if (account.isAdmin) return check("#fbbf24", "text-gray-900");
    if (account.authType === "catid") return check("#3b82f6");
    if (account.authType !== "microsoft") return null;
    return (
        <>
            <img src={microsoftIcon} alt="Microsoft" className="w-4 h-4 shrink-0" />
            {account.catidLinked && check("#fbbf24")}
        </>
    );
}

function AccountRow({ label, status, line, colors, children }: {
    label: string;
    status?: ReactNode;
    line: { borderColor: string };
    colors: any;
    children?: ReactNode;
}) {
    return (
        <div className="flex min-h-14 flex-wrap items-center gap-3 border-t px-1 py-2" style={line}>
            <span className="w-40 text-[15px] font-semibold" style={{ color: colors.onSurface }}>{label}</span>
            <span className="flex-1 text-[15px]">{status}</span>
            {children}
        </div>
    );
}

function AvatarSourcePicker({ value, disabled, onSelect, colors, t }: {
    value: "catid_avatar" | "minecraft_skin";
    disabled: boolean;
    onSelect: (source: "catid_avatar" | "minecraft_skin") => void;
    colors: any;
    t: any;
}) {
    const options: { value: "catid_avatar" | "minecraft_skin"; icon: string; label: string }[] = [
        { value: "catid_avatar", icon: "fa-circle-user", label: t('avatar_source_catid') },
        { value: "minecraft_skin", icon: "fa-gamepad", label: t('avatar_source_minecraft') },
    ];
    return (
        <div className="inline-flex p-1 rounded-lg" style={{ backgroundColor: colors.surfaceContainerHighest }}>
            {options.map((option) => {
                const active = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => onSelect(option.value)}
                        disabled={disabled}
                        className="h-9 px-4 rounded-md text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap disabled:opacity-50"
                        style={active ? { backgroundColor: colors.secondary, color: "#111" } : { color: colors.onSurfaceVariant }}
                    >
                        <i className={`fa-solid ${option.icon} text-sm`}></i>
                        <span>{option.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

function SessionTimer({ session, t, colors, language }: { session: AuthSession, t: any, colors: any, language: string }) {
    const [timeLeft, setTimeLeft] = useState<{
        expired: boolean,
        days: number,
        hours: number,
        minutes: number,
        seconds: number,
        expiryDate: string
    } | null>(null);

    useEffect(() => {
        const calculateTime = () => {
            const now = Date.now();
            let expiresAt: number;

            if (session.authType === "microsoft") {
                // For Microsoft+CatID accounts, use apiTokenExpiresAt (API session expiry)
                // DON'T fall back to tokenExpiresAt — that's the Minecraft access token (~24h)
                if (session.apiTokenExpiresAt) {
                    expiresAt = session.apiTokenExpiresAt;
                } else {
                    // No API expiry info yet — don't show timer
                    return;
                }
            } else {
                // For CatID accounts, use tokenExpiresAt
                expiresAt = session.tokenExpiresAt || 0;
                if (!expiresAt) {
                    const sevenDays = 7 * 24 * 60 * 60 * 1000;
                    const createdAt = session.createdAt || now;
                    expiresAt = createdAt + sevenDays;
                }
            }

            const timeRemaining = expiresAt - now;
            const isExpired = timeRemaining <= 0;

            if (isExpired) {
                setTimeLeft({
                    expired: true,
                    days: 0, hours: 0, minutes: 0, seconds: 0,
                    expiryDate: new Date(expiresAt).toLocaleString(language === "th" ? "th-TH" : "en-US")
                });
                return;
            }

            const days = Math.floor(timeRemaining / (1000 * 60 * 60 * 24));
            const hours = Math.floor((timeRemaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const minutes = Math.floor((timeRemaining % (1000 * 60 * 60)) / (1000 * 60));
            const seconds = Math.floor((timeRemaining % (1000 * 60)) / 1000);

            setTimeLeft({
                expired: false,
                days, hours, minutes, seconds,
                expiryDate: new Date(expiresAt).toLocaleString(language === "th" ? "th-TH" : "en-US", {
                    dateStyle: "short", timeStyle: "medium"
                })
            });
        };

        calculateTime();
        const interval = setInterval(calculateTime, 1000);
        return () => clearInterval(interval);
    }, [session, language]);

    if (!timeLeft) return null;

    if (timeLeft.expired) {
        return (
            <div className="mt-1.5 text-[13px] font-semibold" style={{ color: "#ef4444" }}>
                <span className="flex items-center gap-1">
                    <i className="fa-solid fa-exclamation-triangle" />
                    {t('session_expired')}
                </span>
            </div>
        );
    }

    // Color logic: Red if < 1 hour, Orange if < 24 hours, normal otherwise
    const isUrgent = timeLeft.days === 0 && timeLeft.hours < 1;
    const isWarning = timeLeft.days === 0;
    const textColor = isUrgent ? "#ef4444" : isWarning ? "#f59e0b" : colors.onSurfaceVariant;

    return (
        <div className="mt-1.5 text-[13px]" style={{ color: textColor }}>
            <span className="flex items-center gap-1">
                <i className={`fa-${isUrgent ? 'solid' : 'regular'} fa-clock`} />
                {timeLeft.days > 0 
                    ? `${t('expires_in')} ${timeLeft.days}d ${timeLeft.hours}h ${timeLeft.minutes}m ${timeLeft.seconds}s (${timeLeft.expiryDate})`
                    : `${t('expires_in')} ${timeLeft.hours}h ${timeLeft.minutes}m ${timeLeft.seconds}s`
                }
            </span>
        </div>
    );
}

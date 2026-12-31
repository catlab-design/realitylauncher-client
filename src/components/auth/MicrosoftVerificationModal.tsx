import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icons } from "../ui/Icons";
import { InPage } from "./InPage";
import { useTranslation } from "../../hooks/useTranslation";
import { playClick } from "../../lib/sounds";
import { useMotionPreset } from "../../lib/motion";
import toast from "react-hot-toast";

interface DeviceCodeData {
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresAt: number;
}

/** Steps the backend reports (`ms-login-progress`) after Microsoft approves the code. */
export type MicrosoftLoginStage = "xbox" | "minecraft" | "profile" | "reality";

const STAGES: MicrosoftLoginStage[] = ["xbox", "minecraft", "profile", "reality"];

interface MicrosoftVerificationModalProps {
    isOpen: boolean;
    data: DeviceCodeData | null;
    /** Set once Microsoft approved: the code is spent and sign-in is finishing. */
    stage: MicrosoftLoginStage | null;
    /** Set when polling stopped (expired, declined, failed). */
    error: string | null;
    onRetry: () => void;
    onClose: () => void;
    colors: any;
}

function formatRemaining(ms: number) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function MicrosoftVerificationModal({
    isOpen,
    data,
    stage,
    error,
    onRetry,
    onClose,
    colors
}: MicrosoftVerificationModalProps) {
    const { t } = useTranslation();
    const m = useMotionPreset();
    const waiting = isOpen && !!data && !stage && !error;
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!waiting) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [waiting]);

    if (!isOpen || !data) return null;

    // Closing mid sign-in would leave the backend signed in with no account shown.
    const canClose = !stage;
    const handleClose = () => {
        if (!canClose) return;
        playClick();
        onClose();
    };
    const stageIndex = stage ? STAGES.indexOf(stage) : -1;
    const stageLabel: Record<MicrosoftLoginStage, Parameters<typeof t>[0]> = {
        xbox: 'ms_login_step_xbox',
        minecraft: 'ms_login_step_minecraft',
        profile: 'ms_login_step_profile',
        reality: 'ms_login_step_reality',
    };

    const copyCode = async () => {
        await window.navigator.clipboard.writeText(data.userCode);
        toast.success(t('copy_code_success'));
        playClick();
    };

    const openLink = () => {
        window.api?.openExternal?.(data.verificationUri);
        playClick();
    };

    return (
        <InPage>
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    className="pointer-events-auto absolute inset-0 flex overflow-y-auto px-6 py-8"
                    style={{ backgroundColor: colors.surface }}
                    variants={m.modal.backdrop}
                    {...m.states}
                >
                    <motion.div
                        role="dialog"
                        aria-modal="false"
                        aria-label={t('identity_verification')}
                        className="m-auto flex shrink-0 w-full max-w-[520px] flex-col overflow-hidden rounded-3xl"
                        style={{ backgroundColor: colors.surface }}
                        variants={m.modal.panel}
                    >
                        <div className="flex items-start justify-between gap-4 px-8 pt-8 pb-2">
                            <div>
                                <h2 className="font-display text-3xl leading-tight" style={{ color: colors.onSurface }}>
                                    {stage ? t('ms_login_signing_in') : error ? t('ms_login_failed_title') : t('identity_verification')}
                                </h2>
                                <p className="text-base mt-2" style={{ color: colors.onSurfaceVariant }}>
                                    {stage ? t('ms_login_signing_in_desc') : error ? error : t('microsoft_auth_link_desc')}
                                </p>
                            </div>
                            {canClose && <button
                                type="button"
                                onClick={handleClose}
                                className="flex h-10 w-10 items-center justify-center rounded-full shrink-0 transition hover:brightness-110"
                                style={{ color: colors.onSurface, backgroundColor: colors.surfaceContainerHighest }}
                                aria-label={t('close')}
                            >
                                <Icons.Close className="w-5 h-5" />
                            </button>}
                        </div>

                        {stage && (
                            <ol className="px-8 pt-5 pb-8 flex flex-col gap-2" aria-live="polite">
                                {[null, ...STAGES].map((s, i) => {
                                    const done = i <= stageIndex;
                                    const active = i === stageIndex + 1;
                                    return (
                                        <li
                                            key={s ?? "approved"}
                                            className="flex items-center gap-3 rounded-xl px-4 py-3 text-base"
                                            style={{
                                                backgroundColor: colors.surfaceContainer,
                                                color: done || active ? colors.onSurface : colors.onSurfaceVariant,
                                                opacity: done || active ? 1 : 0.55,
                                            }}
                                        >
                                            {done ? (
                                                <Icons.Check className="w-5 h-5 shrink-0" style={{ color: "#22c55e" }} />
                                            ) : active ? (
                                                <Icons.Spinner className="w-5 h-5 shrink-0 animate-spin" style={{ color: colors.primary }} />
                                            ) : (
                                                <span className="w-5 h-5 shrink-0 rounded-full border-2" style={{ borderColor: colors.onSurfaceVariant }} />
                                            )}
                                            <span className={active ? "font-semibold" : undefined}>
                                                {s ? t(stageLabel[s]) : t('ms_login_step_approved')}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ol>
                        )}

                        {error && !stage && (
                            <div className="px-8 pt-5 pb-8 flex flex-col gap-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClick();
                                        onRetry();
                                    }}
                                    className="w-full h-12 rounded-xl text-base font-bold transition hover:brightness-105 active:scale-[0.99]"
                                    style={{ backgroundColor: colors.secondary, color: "#111" }}
                                >
                                    {t('ms_login_try_again')}
                                </button>
                            </div>
                        )}

                        {waiting && (

                        <div className="px-8 pt-5 pb-8 flex flex-col gap-3">
                            <button
                                type="button"
                                onClick={openLink}
                                className="group w-full p-4 rounded-2xl flex items-center justify-between gap-3 text-left transition hover:brightness-95"
                                style={{ backgroundColor: colors.surfaceContainer }}
                            >
                                <div className="min-w-0">
                                    <div className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t('step_1_website')}</div>
                                    <div className="text-base font-semibold truncate mt-0.5 text-blue-400 group-hover:underline">{data.verificationUri}</div>
                                </div>
                                <Icons.ExternalLink className="w-5 h-5 shrink-0" style={{ color: colors.onSurfaceVariant }} />
                            </button>

                            <button
                                type="button"
                                onClick={copyCode}
                                className="w-full px-4 py-6 rounded-2xl flex flex-col items-center text-center transition hover:brightness-95"
                                style={{ backgroundColor: colors.surfaceContainer }}
                            >
                                <div className="text-sm" style={{ color: colors.onSurfaceVariant }}>{t('step_2_device_code')}</div>
                                <div className="font-display text-4xl tracking-[0.18em] select-all leading-none mt-3" style={{ color: colors.primary }}>
                                    {data.userCode}
                                </div>
                                <div className="mt-4 flex items-center gap-2 text-sm font-semibold" style={{ color: colors.onSurfaceVariant }}>
                                    <Icons.Copy className="w-4 h-4" />
                                    {t('click_to_copy_code')}
                                </div>
                            </button>

                            <button
                                onClick={() => {
                                    copyCode();
                                    openLink();
                                }}
                                className="w-full h-12 mt-2 rounded-xl text-base font-bold transition hover:brightness-105 active:scale-[0.99]"
                                style={{ backgroundColor: colors.secondary, color: "#111" }}
                            >
                                {t('copy_code_and_open_login')}
                            </button>

                            <div
                                className="mt-1 flex items-center justify-center gap-2 text-sm"
                                style={{ color: colors.onSurfaceVariant }}
                                aria-live="polite"
                            >
                                <Icons.Spinner className="w-4 h-4 animate-spin" />
                                <span>{t('ms_login_waiting')}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                    {t('ms_login_expires_in', { time: formatRemaining(data.expiresAt - now) })}
                                </span>
                            </div>
                        </div>
                        )}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
        </InPage>
    );
}

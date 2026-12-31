import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icons } from "../ui/Icons";
import { InPage } from "./InPage";
import { useTranslation } from "../../hooks/useTranslation";
import { playClick } from "../../lib/sounds";
import { useMotionPreset } from "../../lib/motion";

interface LoginModalProps {
    isOpen: boolean;
    onClose: () => void;
    onMicrosoftLogin: () => void;
    onCatIDLogin: () => void;
    colors: any;
}

export function LoginModal({
    isOpen,
    onClose,
    onMicrosoftLogin,
    onCatIDLogin,
    colors
}: LoginModalProps) {
    const { t } = useTranslation();
    const m = useMotionPreset();

    const handleClose = () => {
        playClick();
        onClose();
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
                        aria-label={t('login')}
                        className="m-auto flex shrink-0 w-full max-w-[520px] flex-col overflow-hidden rounded-3xl"
                        style={{ backgroundColor: colors.surface }}
                        variants={m.modal.panel}
                    >
                        <div className="flex items-start justify-between gap-4 px-8 pt-8 pb-2">
                            <div>
                                <h2 className="font-display text-3xl leading-tight" style={{ color: colors.onSurface }}>
                                    {t('login')}
                                </h2>
                                <p className="text-base mt-2" style={{ color: colors.onSurfaceVariant }}>
                                    {t('login_subtitle')}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="flex h-10 w-10 items-center justify-center rounded-full shrink-0 transition hover:brightness-110"
                                style={{ color: colors.onSurface, backgroundColor: colors.surfaceContainerHighest }}
                                aria-label={t('close')}
                            >
                                <Icons.Close className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="px-8 pt-5 pb-8 flex flex-col gap-3">
                            <button
                                onClick={() => {
                                    playClick();
                                    onMicrosoftLogin();
                                }}
                                className="group w-full flex items-center gap-4 px-5 py-4 rounded-2xl text-left transition hover:brightness-95 active:scale-[0.99]"
                                style={{ backgroundColor: colors.surfaceContainer, color: colors.onSurface }}
                            >
                                <svg className="w-8 h-8 shrink-0" viewBox="0 0 21 21" aria-hidden="true">
                                    <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                                    <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                                    <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                                    <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                                </svg>
                                <div className="flex-1 min-w-0">
                                    <div className="text-lg font-bold leading-tight">{t('ms_account')}</div>
                                    <div className="text-sm mt-0.5" style={{ color: colors.onSurfaceVariant }}>{t('premium_authentic')}</div>
                                </div>
                                <Icons.ChevronRight className="w-5 h-5 shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: colors.onSurfaceVariant }} />
                            </button>

                            <button
                                onClick={() => {
                                    playClick();
                                    onCatIDLogin();
                                }}
                                className="group w-full flex items-center gap-4 px-5 py-4 rounded-2xl text-left transition hover:brightness-95 active:scale-[0.99]"
                                style={{ backgroundColor: colors.surfaceContainer, color: colors.onSurface }}
                            >
                                <div className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center" style={{ backgroundColor: "#8b5cf6", color: "#fff" }}>
                                    <Icons.Person className="w-4.5 h-4.5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-lg font-bold leading-tight">{t('id_catlab')}</div>
                                    <div className="text-sm mt-0.5" style={{ color: colors.onSurfaceVariant }}>{t('identity_verification')}</div>
                                </div>
                                <Icons.ChevronRight className="w-5 h-5 shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: colors.onSurfaceVariant }} />
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
        </InPage>
    );
}

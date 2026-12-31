import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icons } from "../ui/Icons";
import { AuthField, AuthSubmit, CatIDFrame } from "./CatIDAuth";
import { InPage } from "./InPage";
import { useTranslation } from "../../hooks/useTranslation";
import { playClick } from "../../lib/sounds";
import { useMotionPreset } from "../../lib/motion";
import toast from "react-hot-toast";

interface CatIDLoginModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLogin: (username: string, password: string) => Promise<void>;
    onRegister: () => void;
    onForgotPassword: () => void;
    colors: any;
}

export function CatIDLoginModal({
    isOpen,
    onClose,
    onLogin,
    onRegister,
    onForgotPassword,
    colors
}: CatIDLoginModalProps) {
    const { t } = useTranslation();
    const m = useMotionPreset();
    const [isLoading, setIsLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const handleClose = () => {
        playClick();
        onClose();
    };

    const handleLogin = async () => {
        playClick();
        const usernameInput = document.getElementById("catid-username") as HTMLInputElement | null;
        const passwordInput = document.getElementById("catid-password") as HTMLInputElement | null;

        if (usernameInput && passwordInput && usernameInput.value && passwordInput.value) {
            setIsLoading(true);
            try {
                await onLogin(usernameInput.value, passwordInput.value);
            } catch (error) {
                console.error(error);
            } finally {
                setIsLoading(false);
            }
        } else {
            toast.error(t('fill_all_fields'));
        }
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
                        aria-label={t('id_catlab')}
                        className="m-auto flex shrink-0 w-full max-w-[520px] flex-col overflow-hidden rounded-xs"
                        style={{ backgroundColor: colors.surface }}
                        variants={m.modal.panel}
                    >
                        <CatIDFrame tab="login" onTab={() => { onRegister(); }} onClose={handleClose} colors={colors}>
                            <AuthField id="catid-username" label={t('username')} icon={<Icons.Person />} colors={colors} autoFocus />
                            <AuthField
                                id="catid-password"
                                type={showPassword ? "text" : "password"}
                                label={t('password')}
                                icon={<Icons.Lock />}
                                colors={colors}
                                onKeyDown={(e) => { if (e.key === "Enter") handleLogin(); }}
                                trailing={
                                    <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={t('password')} className="shrink-0 opacity-60 hover:opacity-100">
                                        {showPassword ? <Icons.EyeOff className="w-5 h-5" /> : <Icons.Eye className="w-5 h-5" />}
                                    </button>
                                }
                            />
                            <button type="button" onClick={() => { playClick(); onForgotPassword(); }} className="self-end text-sm underline underline-offset-4" style={{ color: colors.onSurface }}>
                                {t('forgot_password')}
                            </button>
                            <AuthSubmit colors={colors} onClick={handleLogin} disabled={isLoading}>
                                {isLoading ? "..." : t('login')}
                            </AuthSubmit>
                        </CatIDFrame>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
        </InPage>
    );
}

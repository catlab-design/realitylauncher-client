import type { InputHTMLAttributes, ReactNode } from "react";
import { Icons } from "../ui/Icons";
import { useTranslation } from "../../hooks/useTranslation";
import { playClick } from "../../lib/sounds";

const SITE_URL = "https://reality.notpumpkins.dev";

type Tab = "login" | "register";

/** Frame shared by the CatID sign-in and sign-up screens. */
export function CatIDFrame({ tab, onTab, onClose, colors, children }: {
    tab: Tab;
    onTab: (next: Tab) => void;
    onClose: () => void;
    colors: any;
    children: ReactNode;
}) {
    const { t } = useTranslation();
    const tabs = [
        { id: "login", label: t("login"), Icon: Icons.Login },
        { id: "register", label: t("register"), Icon: Icons.UserPlus },
    ] as const;
    const legal = (path: string, label: string) => (
        <button type="button" onClick={() => (window as any).api?.openExternal(`${SITE_URL}${path}`)} className="underline underline-offset-4" style={{ color: colors.onSurface }}>
            {label}
        </button>
    );

    return (
        <div className="p-8">
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h2 className="font-display text-4xl leading-tight" style={{ color: colors.onSurface }}>CatID</h2>
                    <p className="text-base mt-1" style={{ color: colors.onSurfaceVariant }}>{t("auth_subtitle" as any)}</p>
                </div>
                <button type="button" onClick={onClose} className="w-10 h-10 rounded-xs flex items-center justify-center shrink-0 hover:bg-black/5" style={{ color: colors.onSurface }} aria-label={t("close")}>
                    <Icons.Close className="w-5 h-5" />
                </button>
            </div>

            <div role="tablist" className="grid grid-cols-2 gap-8 mt-6 mb-6">
                {tabs.map(({ id, label, Icon }) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={tab === id}
                        onClick={() => { if (tab !== id) { playClick(); onTab(id); } }}
                        className="h-11 flex items-center justify-center gap-2 text-base font-medium border-b-2"
                        style={{
                            color: tab === id ? colors.onSurface : colors.onSurfaceVariant,
                            borderColor: tab === id ? colors.secondary : "transparent",
                        }}
                    >
                        <Icon className="w-5 h-5" />
                        {label}
                    </button>
                ))}
            </div>

            <div className="flex flex-col gap-4">{children}</div>

            <p className="mt-6 pt-5 border-t text-center text-sm" style={{ borderColor: colors.outlineVariant, color: colors.onSurfaceVariant }}>
                {t("auth_agree" as any)} {legal("/terms", t("auth_terms" as any))} {t("auth_and" as any)} {legal("/privacy", t("auth_privacy" as any))}
            </p>
        </div>
    );
}

/** Text field with its label inside the box. */
export function AuthField({ label, icon, trailing, colors, ...input }: {
    label: string;
    icon: ReactNode;
    trailing?: ReactNode;
    colors: any;
} & InputHTMLAttributes<HTMLInputElement>) {
    return (
        <label className="block rounded-xs border px-3.5 pt-2 pb-2.5 cursor-text focus-within:border-current" style={{ backgroundColor: colors.surfaceContainer, borderColor: colors.outlineVariant, color: colors.onSurface }}>
            <span className="block text-[13px] font-medium">{label}</span>
            <span className="flex items-center gap-2.5 mt-1">
                <span className="shrink-0 [&>svg]:w-5 [&>svg]:h-5" style={{ color: colors.onSurfaceVariant }}>{icon}</span>
                <input {...input} placeholder={input.placeholder ?? label} className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ color: colors.onSurface }} />
                {trailing}
            </span>
        </label>
    );
}

export function AuthSubmit({ colors, children, ...button }: { colors: any; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button type="button" {...button} className="w-full h-12 rounded-xs text-base font-bold pressable hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed" style={{ backgroundColor: colors.secondary, color: "#111" }}>
            {children}
        </button>
    );
}

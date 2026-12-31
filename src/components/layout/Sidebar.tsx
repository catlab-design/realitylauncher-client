import React from "react";
import { useShallow } from "zustand/react/shallow";
import { motion } from "framer-motion";
import { Icons } from "../ui/Icons";
import { playClick } from "../../lib/sounds";
import { useMotionPreset } from "../../lib/motion";
import { useTranslation } from "../../hooks/useTranslation";
import { useConfigStore } from "../../store/configStore";
import { useUiStore } from "../../store/uiStore";
import { useAuthStore } from "../../store/authStore";

interface SidebarProps {
    colors: any;
    onTabSelect?: (tabId: string) => void;
}

type NavItem = { id: string; icon: any; label: string };

/** Narrow left rail: the main pages as icon + label, utilities (admin / settings / about) at the bottom. */
export function Sidebar({ colors, onTabSelect }: SidebarProps) {
    const config = useConfigStore(useShallow((s) => s));
    const { t } = useTranslation(config.language);
    const activeTab = useUiStore((s) => s.activeTab);
    const setActiveTab = useUiStore((s) => s.setActiveTab);
    const session = useAuthStore((s) => s.session);
    const m = useMotionPreset();

    const isAdmin = session?.isAdmin || false;

    const playItems: NavItem[] = [
        { id: "home", icon: Icons.Home, label: t("home") },
        { id: "servers", icon: Icons.Dns, label: t("servers") },
        { id: "modpack", icon: Icons.Modpack, label: t("library") },
    ];
    const discoverItems: NavItem[] = [
        { id: "explore", icon: Icons.Download, label: t("install_tab") },
        { id: "wardrobe", icon: Icons.Hanger, label: t("wardrobe") },
    ];
    const bottomItems: NavItem[] = [
        ...(isAdmin ? [{ id: "admin", icon: Icons.Admin, label: t("admin") }] : []),
        { id: "settings", icon: Icons.Settings, label: t("settings") },
        { id: "about", icon: Icons.Info, label: t("about") },
    ];

    const select = (id: string) => {
        playClick();
        if (activeTab !== id) React.startTransition(() => setActiveTab(id));
        onTabSelect?.(id);
    };

    const renderItem = ({ id, icon: Icon, label }: NavItem) => {
        const active = activeTab === id;
        return (
            <button
                key={id}
                onClick={() => select(id)}
                onDragStart={(e) => e.preventDefault()}
                draggable={false}
                aria-current={active ? "page" : undefined}
                className="relative flex min-h-16 w-full shrink-0 select-none flex-col items-center justify-center gap-1 rounded-xs px-1 py-1.5 hover:bg-black/5"
                style={{ color: active ? "#111" : colors.onSurface }}
            >
                {active && (
                    <motion.span
                        layoutId="sidebar-active"
                        transition={m.tabIndicator}
                        className="absolute inset-0 z-0 rounded-xs"
                        style={{ backgroundColor: colors.secondary }}
                    />
                )}
                <Icon className="pointer-events-none relative z-10 h-5.5 w-5.5" />
                <span className="relative z-10 max-w-full break-words text-center text-xs font-medium leading-tight">{label}</span>
            </button>
        );
    };

    return (
        <nav
            className="custom-scrollbar mt-10 flex w-[calc(5.5rem*var(--text-scale,1))] shrink-0 flex-col gap-1 overflow-y-auto border-r px-2 py-3"
            style={{ backgroundColor: colors.surfaceContainer, borderColor: colors.outlineVariant }}
        >
            {[...playItems, ...discoverItems].map(renderItem)}
            <div className="mt-auto flex flex-col gap-1">{bottomItems.map(renderItem)}</div>
        </nav>
    );
}

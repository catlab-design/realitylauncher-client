import React from "react";
import { motion } from "framer-motion";
import { playClick } from "../../../lib/sounds";
import { MaterialSymbol } from "../../ui/MaterialSymbol";
import { useMotionPreset } from "../../../lib/motion";

interface FilterPopoverItemProps {
    colors: any;
    active: boolean;
    accent?: string;
    onClick: () => void;
    children: React.ReactNode;
    icon?: React.ReactNode;
    /** Single-choice groups: the active highlight slides between items sharing this id. */
    layoutId?: string;
}

export function FilterPopoverItem({ colors, active, accent, onClick, children, icon, layoutId }: FilterPopoverItemProps) {
    const tint = accent || colors.secondary;
    const m = useMotionPreset();
    return (
        <button
            type="button"
            onClick={() => { playClick(); onClick(); }}
            className="relative isolate flex items-center gap-3 px-2 py-2 rounded-lg text-[15px] transition-colors text-left w-full hover:bg-black/5"
            style={{
                
                
                color: colors.onSurface,
                backgroundColor: active && !layoutId ? tint + "22" : "transparent",
                fontWeight: active ? 500 : 400,
            }}
        >
            {active && layoutId && (
                <motion.span
                    layoutId={layoutId}
                    transition={m.tabIndicator}
                    className="absolute inset-0 -z-10 rounded-lg"
                    style={{ backgroundColor: tint + "22" }}
                />
            )}
            {icon ? <span className="w-5 flex items-center justify-center shrink-0">{icon}</span> : <span className="w-5" />}
            <span className="flex-1 truncate">{children}</span>
            {active && (
                <motion.span variants={m.scaleIn} initial="hidden" animate="show" className="flex"><MaterialSymbol name="check" style={{ backgroundColor: tint }} /></motion.span>
            )}
        </button>
    );
}

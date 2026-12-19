import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Icons } from "../../ui/Icons";
import { playClick } from "../../../lib/sounds";
import { useTranslation } from "../../../hooks/useTranslation";
import { boostBlockText, boostErrorText, boostView, errorText } from "../../../lib/boost";
import type { BoostPlan, GameInstance } from "../../../types/launcher";

interface BoostSectionProps {
    instance: GameInstance;
    colors: any;
    language: "th" | "en";
}

const STATE_KEYS = {
    add: "boost_state_add",
    present: "boost_state_present",
    disabled: "boost_state_disabled",
} as const;

export function BoostSection({ instance, colors, language }: BoostSectionProps) {
    const { t } = useTranslation(language);
    const { id, minecraftVersion, loader, loaderVersion } = instance;
    const [plan, setPlan] = useState<BoostPlan | null>(null);
    const [running, setRunning] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

    const refresh = useCallback(async () => {
        try {
            setPlan((await window.api?.boostPlan(id)) ?? null);
        } catch (e) {
            console.error("[Boost] Could not read the instance:", e);
        }
    }, [id]);

    useEffect(() => {
        setConfirming(false);
        refresh();
    }, [refresh, minecraftVersion, loader, loaderVersion]);

    useEffect(() => {
        let alive = true;
        window.api?.isGameRunning(id)
            .then((r) => { if (alive) setRunning(!!r); })
            .catch(() => { });
        const onRunning = (next: boolean) => (d: { instanceId: string }) => {
            if (d.instanceId !== id) return;
            setRunning(next);
            refresh();
        };
        const offStarted = window.api?.onGameStarted(onRunning(true));
        const offStopped = window.api?.onGameStopped(onRunning(false));
        const offProgress = window.api?.onBoostProgress((d) => { if (d.instanceId === id) setProgress(d); });
        return () => {
            alive = false;
            offStarted?.();
            offStopped?.();
            offProgress?.();
        };
    }, [id, refresh]);

    const change = async (action: () => Promise<void>, fallback: (e: unknown) => string) => {
        setBusy(true);
        try {
            await action();
        } catch (e) {
            console.error("[Boost]", e);
            const known = boostErrorText(e);
            toast.error(known ? t(...known) : fallback(e));
        } finally {
            setProgress(null);
            setConfirming(false);
            setBusy(false);
            refresh();
        }
    };

    const install = () => change(async () => {
        const count = await window.api!.boostInstall(id);
        toast.success(t("boost_installed", { count }));
    }, (e) => `${t("boost_install_failed")} (${errorText(e)})`);

    const remove = () => change(async () => {
        const { kept } = await window.api!.boostRemove(id);
        toast.success(t("boost_removed"));
        if (kept.length > 0) toast(t("boost_kept", { files: kept.join(", ") }));
    }, errorText);

    if (!plan) return null;

    const view = boostView(plan);
    const toAdd = plan.mods.filter((m) => m.state === "add").length;
    const status = () => {
        if (busy && progress) return t("boost_installing", progress);
        if (view === "installed") return t("boost_installed", { count: plan.installedCount });
        if (view === "complete") return t("boost_complete");
        if (view === "blocked") return t(...boostBlockText(plan.blocked!));
        return t("boost_desc");
    };
    const btn = "px-4 py-2 rounded-xl text-sm font-bold transition-all border flex items-center gap-2 shrink-0 disabled:opacity-50 hover:brightness-110";
    const btnStyle = { borderColor: colors.outline + "30", color: colors.onSurface };
    const primaryStyle = { backgroundColor: colors.secondary, borderColor: colors.secondary, color: "#111" };

    return (
        <div className="p-4 rounded-xl transition-colors" style={{ backgroundColor: colors.surfaceContainerHighest }}>
            <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <h4 className="font-medium" style={{ color: colors.onSurface }}>
                        <i className="fa-solid fa-bolt text-sm mr-2" />
                        {t("boost_title")}
                    </h4>
                    <p className="text-sm opacity-70" aria-live="polite" style={{ color: colors.onSurfaceVariant }}>{status()}</p>
                </div>
                {view === "installed" && (
                    <button type="button" onClick={() => { playClick(); remove(); }} disabled={busy || running} className={btn} style={btnStyle}>
                        {busy ? <Icons.Spinner className="w-4 h-4 animate-spin" /> : <Icons.Trash className="w-4 h-4" />}
                        {t("boost_remove")}
                    </button>
                )}
                {view === "available" && !confirming && (
                    <button type="button" onClick={() => { playClick(); setConfirming(true); }} disabled={busy || running} className={btn} style={btnStyle}>
                        {t("boost_install")}
                    </button>
                )}
            </div>
            {view === "available" && confirming && (
                <div className="mt-4 space-y-3">
                    <ul className="space-y-1.5 text-sm">
                        {plan.mods.map((m) => (
                            <li key={m.id} className="flex items-center justify-between gap-3">
                                <span style={{ color: colors.onSurface }}>
                                    {m.name} {m.state === "add" && <span className="opacity-60">{m.version}</span>}
                                </span>
                                <span style={{ color: m.state === "add" ? colors.secondary : colors.onSurfaceVariant }}>
                                    {t(STATE_KEYS[m.state])}
                                </span>
                            </li>
                        ))}
                    </ul>
                    <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => { playClick(); setConfirming(false); }} disabled={busy} className={btn} style={btnStyle}>
                            {t("cancel")}
                        </button>
                        <button type="button" onClick={() => { playClick(); install(); }} disabled={busy || running} className={btn} style={primaryStyle}>
                            {busy && <Icons.Spinner className="w-4 h-4 animate-spin" />}
                            {t("boost_confirm", { count: toAdd })}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

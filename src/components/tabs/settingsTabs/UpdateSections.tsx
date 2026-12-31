import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import type { SettingsTabProps } from "./AccountTab";
import { motion } from "framer-motion";
import banner from "../../../assets/banner.png";
import { useMotionPreset } from "../../../lib/motion";
import { getContrastColor } from "../../../lib/utils";
import { useTranslation } from "../../../hooks/useTranslation";
import { Toggle, buttonClass, buttonStyle } from "./SettingsUI";

export function UpdateSections({ config, updateConfig, colors }: SettingsTabProps) {
    const [appVersion, setAppVersion] = useState<string>("0.0.0");
    const [isDevMode, setIsDevMode] = useState<boolean>(false);
    type UpdateStatusType = "idle" | "checking" | "available" | "downloading" | "ready";
    const [updateStatus, setUpdateStatus] = useState<UpdateStatusType>("idle");
    const [updateInfo, setUpdateInfo] = useState<{ version: string; releaseDate: string } | null>(null);
    const [downloadProgress, setDownloadProgress] = useState<number>(0);
    const { t } = useTranslation(config.language);

    const windowApi = (window as any).api;
    const m = useMotionPreset();




    const checkLatestFromApi = async (): Promise<boolean> => {
        const result = await windowApi?.checkLatestVersion?.();
        if (!result?.ok) {
            throw new Error(result?.error || "check failed");
        }
        if (result.updateAvailable && result.latest) {
            setUpdateInfo({ version: result.latest, releaseDate: result.releaseDate || "" });
            setUpdateStatus("available");
            return true;
        }
        setUpdateStatus("idle");
        return false;
    };

    useEffect(() => {
        (async () => {
            const version = await windowApi?.getAppVersion?.();
            const devMode = await windowApi?.isDevMode?.();
            if (version) setAppVersion(version);
            if (devMode !== undefined) setIsDevMode(devMode);


            try {
                await checkLatestFromApi();
            } catch {

            }
        })();

        const cleanups: (() => void)[] = [];

        if (windowApi?.onUpdateAvailable) {
            cleanups.push(windowApi.onUpdateAvailable((data: { version: string; releaseDate: string }) => {
                setUpdateInfo(data);
                setUpdateStatus("available");
            }));
        }
        if (windowApi?.onUpdateProgress) {
            cleanups.push(windowApi.onUpdateProgress((data: { percent: number }) => {
                setDownloadProgress(data.percent);
                setUpdateStatus("downloading");
            }));
        }
        if (windowApi?.onUpdateDownloaded) {
            cleanups.push(windowApi.onUpdateDownloaded((data: { version: string; releaseDate: string }) => {
                setUpdateInfo(data);
                setUpdateStatus("ready");
            }));
        }
        if (windowApi?.onUpdateNotAvailable) {
            cleanups.push(windowApi.onUpdateNotAvailable(() => {
                setUpdateStatus("idle");
            }));
        }

        return () => cleanups.forEach(fn => fn());
    }, []);

    const ink = getContrastColor(colors.secondary);
    const hasNews = updateStatus !== "idle" && updateStatus !== "checking" && !!updateInfo;
    const heroButton = "h-13 min-w-55 shrink-0 rounded-xl px-8 text-lg font-bold transition-[filter] hover:brightness-125";

    const download = async () => {
        // Download, verify (minisign) and stage the update in the app;
        // "update-progress" / "update-downloaded" move this card on.
        setDownloadProgress(0);
        setUpdateStatus("downloading");
        toast.success(t('downloading_update'));
        const result = await windowApi?.downloadUpdate?.()
            .catch((e: unknown) => ({ ok: false, error: String(e) }));
        if (!result?.ok) {
            setUpdateStatus("available");
            toast.error(result?.error ? `${t('download_failed')}: ${result.error}` : t('download_failed'));
        } else if (result.alreadyDownloaded) {
            setUpdateStatus("ready");
        }
    };

    const install = async () => {
        try {
            await windowApi?.installUpdate?.();
        } catch {
            toast.error(t('install_failed'));
        }
    };

    const check = async () => {
        if (updateStatus === "checking") return;
        if (isDevMode) {
            toast(t('cannot_check_in_dev'), { icon: "⚠️" });
            return;
        }
        setUpdateStatus("checking");
        toast.loading(t('checking_for_updates'), { id: "check-update" });
        try {
            if (await checkLatestFromApi()) {
                toast.dismiss("check-update");
            } else {
                toast.success(t('already_latest_version'), { id: "check-update" });
            }
        } catch {
            setUpdateStatus("idle");
            toast.error(t('update_check_failed'), { id: "check-update" });
        }
    };

    return (
        <motion.div variants={m.fadeUp} className="space-y-2">
            {/* The banner is light in every theme, so the text on it stays dark. */}
            <div className="rounded-xl bg-cover bg-center px-7 py-8 text-[#111]" style={{ backgroundImage: `url(${banner})` }}>
                <div className="flex flex-wrap items-center justify-between gap-6">
                    <div className="min-w-0">
                        <p className="mb-1 w-fit rounded-md px-2.5 py-0.5 text-[15px] font-semibold" style={hasNews ? { backgroundColor: colors.secondary, color: ink } : { backgroundColor: "#fff" }}>
                            {!hasNews ? t('up_to_date') : !isDevMode && updateStatus === "ready" ? t('ready_to_install') : updateStatus === "downloading" ? t('downloading') : t('update_available')}
                        </p>
                        <p className="text-4xl font-bold leading-tight">
                            {hasNews ? t('version_label').replace('{version}', updateInfo!.version) : "Reality Launcher"}
                        </p>
                        <p className="text-sm">
                            {t('current_version_label').replace('{version}', appVersion)} · {isDevMode ? t('dev') : t('stable')}
                        </p>
                    </div>
                    {!isDevMode && hasNews && updateStatus === "available" && (
                        <button type="button" onClick={download} className={heroButton} style={{ backgroundColor: colors.secondary, color: ink }}>
                            {t('download')}
                        </button>
                    )}
                    {!isDevMode && hasNews && updateStatus === "ready" && (
                        <button type="button" onClick={install} className={heroButton} style={{ backgroundColor: colors.secondary, color: ink }}>
                            {t('install_and_restart')}
                        </button>
                    )}
                    {hasNews && updateStatus === "downloading" && (
                        <span className="text-4xl font-bold tabular-nums">{downloadProgress.toFixed(0)}%</span>
                    )}
                </div>
                {hasNews && updateStatus === "downloading" && (
                    <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-black/15">
                        <div className="h-full w-full transition-transform duration-300 ease-out" style={{ transform: `translateX(${downloadProgress - 100}%)`, backgroundColor: "#111" }} />
                    </div>
                )}
                {!isDevMode && updateStatus === "ready" && config.autoUpdateEnabled && updateInfo && (
                    <p className="mt-3 text-sm">{t('update_ready_next_restart').replace('{version}', updateInfo.version)}</p>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl px-5 py-3" style={{ backgroundColor: colors.surfaceContainer }}>
                <div className="flex items-center gap-3" title={t('auto_update_desc')}>
                    <Toggle
                        checked={!!config.autoUpdateEnabled}
                        label={t('auto_update')}
                        colors={colors}
                        onChange={() => {
                            const newValue = !config.autoUpdateEnabled;
                            updateConfig({ autoUpdateEnabled: newValue });
                            toast.success(newValue ? t('auto_update_on') : t('auto_update_off'));
                        }}
                    />
                    <span className="text-sm font-semibold" style={{ color: colors.onSurface }}>{t('auto_update')}</span>
                </div>
                {isDevMode && <span className="text-sm" style={{ color: "#c2650a" }}>{t('update_disabled_dev')}</span>}
                <button
                    type="button"
                    onClick={check}
                    disabled={updateStatus === "checking" || isDevMode}
                    className={buttonClass}
                    style={{ ...buttonStyle(colors), opacity: isDevMode ? 0.5 : 1 }}
                >
                    <i className={`fa-solid ${updateStatus === "checking" ? "fa-spinner fa-spin" : "fa-sync"} text-sm`}></i>
                    {updateStatus === "checking" ? t('checking_for_updates') : t('check_for_updates')}
                </button>
            </div>
        </motion.div>
    );
}

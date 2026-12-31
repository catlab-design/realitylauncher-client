import { useState, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMotionPreset } from "../../../lib/motion";
import toast from "react-hot-toast";
import { playClick } from "../../../lib/sounds";
import type { LauncherConfig } from "../../../types/launcher";
import type { SettingsTabProps } from "./AccountTab";
import { useTranslation } from "../../../hooks/useTranslation";
import { SettingsPage, SettingsSection, SettingsRow, Segmented, fieldClass, fieldStyle, buttonClass, buttonStyle, primaryButtonStyle } from "./SettingsUI";
import { JvmPresetPicker } from "./JvmPresetPicker";
import { globalPreset } from "../../../lib/jvmPreset";

interface JavaInstallProgress {
    majorVersion: number;
    phase: string;
    percent: number;
    message: string;
}

export function JavaTab({ config, updateConfig, colors }: SettingsTabProps) {
    const [isDetectingJava, setIsDetectingJava] = useState(false);
    const [testingJavaPath, setTestingJavaPath] = useState<string | null>(null);
    const [installingJava, setInstallingJava] = useState<number | null>(null);
    const [deletingJava, setDeletingJava] = useState<number | null>(null);
    const [installProgress, setInstallProgress] = useState<JavaInstallProgress | null>(null);
    const [detectedJavasForModal, setDetectedJavasForModal] = useState<{ targetKey: "java25" | "java21" | "java17" | "java8"; versionLabel: string; javas: any[] } | null>(null);
    const { t } = useTranslation(config.language);
    const m = useMotionPreset();

    const windowApi = (window as any).api;

    useEffect(() => {
        const unsubscribe = windowApi?.onJavaInstallProgress?.((data: JavaInstallProgress) => {
            setInstallProgress(data);
            if (data.phase === "complete" || data.phase === "error") {
                setTimeout(() => setInstallProgress(null), 2000);
            }
        });
        return () => unsubscribe?.();
    }, []);

    
    const renderJavaSection = (
        version: number,
        label: string,
        pathKey: "java25" | "java21" | "java17" | "java8",
        detectCondition: (majorVersion: number) => boolean
    ) => {
        const progressForThis = installProgress?.majorVersion === version ? installProgress : null;
        const isInstallingThis = installingJava === version || !!progressForThis;

        return (
            <SettingsRow
                colors={colors}
                icon={<i className="fa-brands fa-java text-xl" style={{ color: "#f89820" }} />}
                title={t('java_install_path').replace('{version}', label)}
                below={
            <div className="space-y-3">
                <input
                    type="text"
                    value={config.javaPaths?.[pathKey] || "/path/to/java"}
                    readOnly
                    title={config.javaPaths?.[pathKey] || undefined}
                    className={`${fieldClass} w-full font-mono text-[13px]`}
                    style={{
                        ...fieldStyle(colors),
                        color: config.javaPaths?.[pathKey] ? colors.onSurface : colors.onSurfaceVariant
                    }}
                />

                {}
                {isInstallingThis && progressForThis && (
                    <div>
                        <div className="flex justify-between gap-4 text-sm mb-1.5" style={{ color: colors.onSurfaceVariant }}>
                            <span className="truncate">{progressForThis.message}</span>
                            <span className="font-semibold shrink-0" style={{ color: colors.onSurface }}>{progressForThis.percent}%</span>
                        </div>
                        <div className="w-full h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: colors.surfaceContainerHighest }}>
                            <div
                                className="h-full w-full rounded-full transition-transform duration-300 ease-out"
                                style={{
                                    transform: `translateX(${progressForThis.percent - 100}%)`,
                                    backgroundColor: progressForThis.phase === "error" ? "#ef4444" : colors.secondary
                                }}
                            />
                        </div>
                    </div>
                )}

                <div className="flex gap-2.5 flex-wrap">
                    <button
                        onClick={async () => {
                            if (config.clickSoundEnabled) playClick();
                            setInstallingJava(version);
                            try {
                                const result = await windowApi?.installJava?.(version);
                                if (result?.ok && result.path) {
                                    updateConfig({ javaPaths: { ...config.javaPaths, [pathKey]: result.path } });
                                    toast.success(t('java_install_success').replace('{version}', label));
                                } else {
                                    toast.error(result?.error || t('java_install_failed'));
                                }
                            } catch { toast.error(t('java_install_failed')); }
                            finally { setInstallingJava(null); }
                        }}
                        disabled={isInstallingThis}
                        className={buttonClass}
                        style={{
                            ...primaryButtonStyle(colors),
                            opacity: isInstallingThis ? 0.7 : 1
                        }}
                    >
                        <i className={`fa-solid ${isInstallingThis ? "fa-spinner fa-spin" : "fa-download"}`}></i>
                        {isInstallingThis ? (progressForThis?.message?.substring(0, 20) || t('installing')) : t('install')}
                    </button>
                    <button
                        onClick={async () => {
                            if (config.clickSoundEnabled) playClick();
                            setIsDetectingJava(true);
                            try {
                                const javas = await windowApi?.detectJavaInstallations?.();
                                const filtered = javas?.filter((j: any) => detectCondition(j.majorVersion));
                                if (filtered && filtered.length > 0) {
                                    setDetectedJavasForModal({ targetKey: pathKey, versionLabel: label, javas: filtered });
                                } else {
                                    toast.error(t('java_not_found_with_version').replace('{version}', label));
                                }
                            } catch { toast.error(t('java_detect_failed')); }
                            finally { setIsDetectingJava(false); }
                        }}
                        disabled={isDetectingJava}
                        className={buttonClass}
                        style={buttonStyle(colors)}
                    >
                        <i className="fa-solid fa-magnifying-glass"></i>
                        {t('detect')}
                    </button>
                    <button
                        onClick={async () => {
                            if (config.clickSoundEnabled) playClick();
                            const path = await windowApi?.browseJava?.();
                            if (path) {
                                updateConfig({ javaPaths: { ...config.javaPaths, [pathKey]: path } });
                                toast.success(t('java_configured_successfully').replace('{version}', label));
                            }
                        }}
                        className={buttonClass}
                        style={buttonStyle(colors)}
                    >
                        <i className="fa-solid fa-folder-open"></i>
                        {t('browse')}
                    </button>
                    <button
                        onClick={async () => {
                            if (config.clickSoundEnabled) playClick();
                            const path = config.javaPaths?.[pathKey];
                            if (!path || path === "/path/to/java") {
                                toast.error(t('java_not_configured').replace('{version}', label));
                                return;
                            }
                            setTestingJavaPath(path);
                            try {
                                const result = await windowApi?.testJavaExecution?.(path);
                                if (result?.ok) {
                                    toast.success(t('java_test_success').replace('{version}', result.version ? ` (v${result.version})` : ""));
                                } else {
                                    toast.error(result?.error || t('java_test_failed'));
                                }
                            } catch { toast.error(t('java_test_failed')); }
                            finally { setTestingJavaPath(null); }
                        }}
                        disabled={testingJavaPath === config.javaPaths?.[pathKey]}
                        className={buttonClass}
                        style={buttonStyle(colors)}
                    >
                        <i className={`fa-solid ${testingJavaPath === config.javaPaths?.[pathKey] ? "fa-spinner fa-spin" : "fa-play"}`}></i>
                        {t('test')}
                    </button>
                    {config.javaPaths?.[pathKey] && config.javaPaths[pathKey] !== "/path/to/java" && (
                        <button
                            onClick={async () => {
                                if (config.clickSoundEnabled) playClick();
                                setDeletingJava(version);
                                try {
                                    // ลบโฟลเดอร์ Java ที่ launcher ติดตั้งไว้ (ถ้ามี)
                                    await windowApi?.deleteJava?.(version);
                                    // ลบ config
                                    updateConfig({ javaPaths: { ...config.javaPaths, [pathKey]: undefined } });
                                    toast.success(t('java_deleted_successfully').replace('{version}', label));
                                } catch {
                                    toast.error(t('java_delete_failed').replace('{version}', label));
                                } finally {
                                    setDeletingJava(null);
                                }
                            }}
                            disabled={deletingJava === version}
                            className={buttonClass}
                            style={{ backgroundColor: "rgba(239,68,68,0.12)", borderColor: "transparent", color: "#ef4444" }}
                        >
                            <i className={`fa-solid ${deletingJava === version ? "fa-spinner fa-spin" : "fa-trash"}`}></i>
                            {deletingJava === version ? t('deleting') : t('clear')}
                        </button>
                    )}
                </div>
            </div>
                }
            />
        );
    };

    return (
        <>
            <SettingsPage title={t('tab_java')} colors={colors}>
                <SettingsSection colors={colors}>
                    <SettingsRow
                        colors={colors}
                        title={t('java_provider')}
                        description={t('java_provider_desc')}
                        below={
                            <Segmented
                                value={config.javaProvider ?? "corretto"}
                                colors={colors}
                                options={[
                                    { value: "corretto", label: "Amazon Corretto" },
                                    { value: "graalvm", label: "Oracle GraalVM" },
                                ]}
                                onChange={(value) => updateConfig({ javaProvider: value })}
                            />
                        }
                    />
                    <SettingsRow
                        colors={colors}
                        icon={<i className="fa-brands fa-java text-lg"></i>}
                        title={t('jvm_preset')}
                        description={t('jvm_preset_desc')}
                        below={
                            <JvmPresetPicker
                                value={globalPreset(config)}
                                customArguments={config.javaArguments}
                                language={config.language}
                                colors={colors}
                                onSelect={(choice) => { if (choice !== "inherit") updateConfig({ jvmPreset: choice }); }}
                                onCustomArguments={(javaArguments) => updateConfig({ javaArguments, jvmPreset: "custom" })}
                            />
                        }
                    />
                </SettingsSection>
                <SettingsSection colors={colors}>
                    {renderJavaSection(25, "25", "java25", (v) => v >= 25)}
                    {renderJavaSection(21, "21", "java21", (v) => v >= 21 && v < 25)}
                    {renderJavaSection(17, "17", "java17", (v) => v >= 17 && v < 21)}
                    {renderJavaSection(8, "8", "java8", (v) => v >= 8 && v < 17)}
                </SettingsSection>
            </SettingsPage>

            <AnimatePresence>
                {detectedJavasForModal && (
                    <motion.div
                        key="java-detected-modal"
                        className="fixed inset-0 z-100 flex items-center justify-center p-4 backdrop-blur-sm"
                        style={{ backgroundColor: "rgba(0,0,0,0.6)" }}
                        variants={m.modal.backdrop}
                        initial="hidden"
                        animate="show"
                        exit="exit"
                    >
                        <motion.div
                            role="dialog"
                            aria-modal="true"
                            variants={m.modal.panel}
                            className="w-full max-w-4xl rounded-2xl flex flex-col overflow-hidden shadow-2xl"
                            style={{ backgroundColor: colors.surface, border: `1px solid ${colors.outlineVariant}` }}
                        >
                            <div className="px-6 py-5 flex items-center justify-between border-b" style={{ borderColor: colors.outlineVariant }}>
                                <h3 className="font-bold text-xl" style={{ color: colors.onSurface }}>
                                    Select Java Version
                                </h3>
                                <button
                                    onClick={() => { if (config.clickSoundEnabled) playClick(); setDetectedJavasForModal(null); }}
                                    className="hover:brightness-110 transition flex items-center justify-center w-10 h-10 rounded-full"
                                    style={{ backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface }}
                                >
                                    <i className="fa-solid fa-xmark"></i>
                                </button>
                            </div>
                            <div className="px-6 py-4 overflow-y-auto max-h-[50vh] custom-scrollbar">
                                <table className="w-full text-left text-[15px] whitespace-nowrap">
                                    <thead>
                                        <tr style={{ color: colors.onSurfaceVariant }}>
                                            <th className="text-sm font-semibold pb-3 pr-4">Version</th>
                                            <th className="text-sm font-semibold pb-3 pr-4 w-full">Path</th>
                                            <th className="text-sm font-semibold pb-3 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y" style={{ borderColor: colors.outlineVariant }}>
                                        {detectedJavasForModal.javas.map((java, idx) => {
                                            const isSelected = config.javaPaths?.[detectedJavasForModal.targetKey] === java.path;
                                            return (
                                                <tr key={idx} style={{ color: colors.onSurface }}>
                                                    <td className="py-3.5 pr-4 font-mono font-semibold">{java.majorVersion}</td>
                                                    <td className="py-3.5 pr-4">
                                                        <div className="max-w-100 sm:max-w-125 md:max-w-175 truncate overflow-hidden text-ellipsis font-mono text-[13px]" title={java.path}>
                                                            {java.path}
                                                        </div>
                                                    </td>
                                                    <td className="py-3.5 text-right">
                                                        <button
                                                            onClick={() => {
                                                                if (config.clickSoundEnabled) playClick();
                                                                updateConfig({ javaPaths: { ...config.javaPaths, [detectedJavasForModal.targetKey]: java.path } });
                                                                toast.success(t('java_configured_successfully').replace('{version}', detectedJavasForModal.versionLabel));
                                                                setDetectedJavasForModal(null);
                                                            }}
                                                            disabled={isSelected}
                                                            className="h-10 px-4 rounded-lg font-semibold text-sm transition hover:brightness-110 whitespace-nowrap flex items-center justify-center gap-2 ml-auto"
                                                            style={{
                                                                backgroundColor: isSelected ? "transparent" : colors.secondary,
                                                                color: isSelected ? colors.onSurfaceVariant : "#111",
                                                                border: isSelected ? `1px solid ${colors.outlineVariant}` : `1px solid ${colors.secondary}`
                                                            }}
                                                        >
                                                            <i className={`fa-solid ${isSelected ? "fa-check" : "fa-plus"}`}></i>
                                                            {isSelected ? "Selected" : "Select"}
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            <div className="px-6 py-4 flex justify-end" style={{ backgroundColor: colors.surfaceContainer, borderTop: `1px solid ${colors.outlineVariant}` }}>
                                <button
                                    onClick={() => { if (config.clickSoundEnabled) playClick(); setDetectedJavasForModal(null); }}
                                    className={buttonClass}
                                    style={buttonStyle(colors)}
                                >
                                    Cancel
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
}

import toast from "react-hot-toast";
import type { SettingsTabProps } from "./AccountTab";
import { useTranslation } from "../../../hooks/useTranslation";
import { SettingsPage, SettingsSection, SettingsRow, Toggle } from "./SettingsUI";
import { UpdateSections } from "./UpdateSections";

export function LauncherTab({ config, updateConfig, colors }: SettingsTabProps) {
    const windowApi = (window as any).api;
    const { t } = useTranslation(config.language);

    return (
        <SettingsPage title={t("launcher_settings")} colors={colors}>
            <UpdateSections config={config} updateConfig={updateConfig} colors={colors} />

            <SettingsSection title={t("launcher_display")} colors={colors}>
                {/* One card, hairline dividers. */}
                <div className="grid gap-px overflow-hidden rounded-xl *:rounded-none" style={{ backgroundColor: colors.outlineVariant }}>
                    <SettingsRow
                        colors={colors}
                        title={t('performance_mode')}
                        description={t('performance_mode_desc')}
                    >
                        <Toggle
                            checked={!!config.performanceMode}
                            label={t('performance_mode')}
                            colors={colors}
                            onChange={() => updateConfig({ performanceMode: !config.performanceMode })}
                        />
                    </SettingsRow>
                    <SettingsRow title={t("fullscreen")} description={t("fullscreen_desc")} colors={colors}>
                        <Toggle
                            checked={!!config.fullscreen}
                            label={t("fullscreen")}
                            colors={colors}
                            onChange={async () => {
                                if (!windowApi) {
                                    toast.error(t("electron_required"));
                                    return;
                                }
                                await windowApi.windowMaximize();
                                const isMaximized = await windowApi.windowIsMaximized();
                                updateConfig({ fullscreen: isMaximized });
                            }}
                        />
                    </SettingsRow>
                </div>
            </SettingsSection>

            <div className="space-y-3 border-t px-1 pt-4" style={{ borderColor: colors.outlineVariant }}>
                <div className="flex items-center justify-between gap-4">
                    <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>
                        <span className="mr-3 font-semibold">{t('telemetry')}</span>{t('telemetry_desc')}
                    </p>
                    <Toggle
                        checked={!!config.telemetryEnabled}
                        colors={colors}
                        label={t('telemetry')}
                        onChange={() => {
                            const newValue = !config.telemetryEnabled;
                            updateConfig({ telemetryEnabled: newValue });
                            toast.success(newValue ? t('telemetry_on') : t('telemetry_off'));
                        }}
                    />
                </div>
                <div className="flex items-center justify-between gap-4">
                    <p className="text-sm" style={{ color: colors.onSurfaceVariant }}>
                        <span className="mr-3 font-semibold">{t("reset_settings")}</span>{t("reset_settings_desc")}
                    </p>
                    <button
                        type="button"
                        onClick={async () => {
                            if (confirm(t("reset_settings_confirm"))) {
                                try {
                                    const { useConfigStore } = await import("../../../store/configStore");
                                    useConfigStore.getState().resetConfig();

                                    if (windowApi?.resetConfig) {
                                        await windowApi.resetConfig();
                                    }

                                    toast.success(t("settings_reset_success_reload"));
                                    setTimeout(() => window.location.reload(), 500);
                                } catch (err) {
                                    console.error("Reset failed:", err);
                                    toast.error(t("settings_reset_failed"));
                                }
                            }
                        }}
                        className="shrink-0 text-sm font-semibold text-red-500 underline hover:text-red-400"
                    >
                        {t("reset_settings")}
                    </button>
                </div>
            </div>
        </SettingsPage>
    );
}

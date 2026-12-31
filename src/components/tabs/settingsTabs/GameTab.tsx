import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import type { SettingsTabProps } from "./AccountTab";
import { useTranslation } from "../../../hooks/useTranslation";
import { cachedMaxRam, cachedSystemRam } from "../../../api";
import { SettingsPage, SettingsSection, SettingsRow, Toggle, Segmented, fieldClass, fieldStyle } from "./SettingsUI";
import { CatskinRow } from "./ConnectionRows";
import { RamSlider, RamPresetChips, RAM_PRESETS, formatRam } from "./RamSlider";
import { recommendedRamFor } from "../../../lib/ramAdvice";

export function GameTab({ config, updateConfig, colors }: SettingsTabProps) {
    const [maxRamMB, setMaxRamMB] = useState(cachedMaxRam);
    const [systemRamMB, setSystemRamMB] = useState(cachedSystemRam);
    const [perfTools, setPerfTools] = useState<{ linux: boolean; mangohud: boolean; gamemode: boolean; wayland: boolean } | null>(null);
    const { t } = useTranslation(config.language);

    useEffect(() => {
        (window as any).api?.linuxPerfTools?.().then(setPerfTools).catch(() => setPerfTools(null));
    }, []);

    useEffect(() => {
        (async () => {
            const maxRam = await (window as any).api?.getMaxRam?.();
            const systemRam = await (window as any).api?.getSystemRam?.();
            if (maxRam) setMaxRamMB(maxRam);
            if (systemRam) setSystemRamMB(systemRam);
        })();
    }, []);

    const recommendedRam = recommendedRamFor(systemRamMB, maxRamMB);
    const ramTicks = [...RAM_PRESETS, { label: t('recommended'), value: recommendedRam }];

    return (
        <SettingsPage title={t('tab_game')} colors={colors}>
            <SettingsSection colors={colors}>
                <SettingsRow
                    colors={colors}
                    icon={<i className="fa-solid fa-memory text-base"></i>}
                    title={t('memory_allocated')}
                    description={t('ram_description').replace('{gb}', (systemRamMB / 1024).toFixed(0))}
                    below={
                        <div className="space-y-3">
                            <RamSlider
                                value={config.ramMB}
                                maxRamMB={maxRamMB}
                                ticks={ramTicks}
                                onChange={(ramMB) => updateConfig({ ramMB })}
                                colors={colors}
                                ariaLabel={t('memory_allocated')}
                            />
                            <RamPresetChips
                                value={config.ramMB}
                                capMB={maxRamMB}
                                recommendedMB={recommendedRam}
                                recommendedLabel={t('recommended')}
                                onSelect={(ramMB, recommended) => {
                                    updateConfig({ ramMB });
                                    if (recommended) toast.success(`${t('recommended')}: ${formatRam(ramMB)}`);
                                }}
                                colors={colors}
                            />
                        </div>
                    }
                />
            </SettingsSection>

            <SettingsSection colors={colors}>

                <SettingsRow
                    title={t("window_size")}
                    description={t("window_size_desc")}
                    colors={colors}
                    below={!config.windowAuto ? (
                        <div className="flex gap-3">
                            <div className="flex-1">
                                <label className="text-sm font-medium mb-1.5 block" style={{ color: colors.onSurfaceVariant }}>{t("width")}</label>
                                <input
                                    type="number"
                                    value={config.windowWidth}
                                    onChange={(e) => updateConfig({ windowWidth: Number(e.target.value) })}
                                    className={`${fieldClass} w-full`}
                                    style={fieldStyle(colors)}
                                />
                            </div>
                            <div className="flex-1">
                                <label className="text-sm font-medium mb-1.5 block" style={{ color: colors.onSurfaceVariant }}>{t("height")}</label>
                                <input
                                    type="number"
                                    value={config.windowHeight}
                                    onChange={(e) => updateConfig({ windowHeight: Number(e.target.value) })}
                                    className={`${fieldClass} w-full`}
                                    style={fieldStyle(colors)}
                                />
                            </div>
                        </div>
                    ) : undefined}
                >
                    <span className="text-sm font-medium" style={{ color: colors.onSurfaceVariant }}>{t("auto")}</span>
                    <Toggle
                        checked={!!config.windowAuto}
                        label={t("auto")}
                        colors={colors}
                        onChange={() => updateConfig({ windowAuto: !config.windowAuto })}
                    />
                </SettingsRow>

                <SettingsRow
                    title={t("close_on_launch")}
                    description={t("close_on_launch_desc")}
                    colors={colors}
                    below={
                        <Segmented
                            value={config.closeOnLaunch as string}
                            colors={colors}
                            options={[
                                { value: "keep-open", label: t("keep_open") },
                                { value: "hide-reopen", label: t("hide_reopen") },
                                { value: "close", label: t("close_launcher") },
                            ]}
                            onChange={(value) => updateConfig({ closeOnLaunch: value as any })}
                        />
                    }
                />

                <SettingsRow
                    colors={colors}
                    icon={<i className="fa-solid fa-bolt text-base"></i>}
                    title={t('disable_hotswap')}
                    description={t('disable_hotswap_desc')}
                >
                    <Toggle
                        checked={!!config.disableHotswap}
                        label={t('disable_hotswap')}
                        colors={colors}
                        onChange={() => updateConfig({ disableHotswap: !config.disableHotswap })}
                    />
                </SettingsRow>

                <CatskinRow config={config} updateConfig={updateConfig} colors={colors} />
            </SettingsSection>

            {perfTools?.linux && (
                <SettingsSection title={t('linux_performance')} colors={colors}>
                    <SettingsRow
                        colors={colors}
                        icon={<i className="fa-solid fa-gauge-high text-base"></i>}
                        title={t('mangohud')}
                        description={perfTools.mangohud ? t('mangohud_desc') : t('tool_not_installed').replace('{tool}', 'MangoHud')}
                    >
                        <Toggle
                            checked={perfTools.mangohud && !!config.enableMangoHud}
                            disabled={!perfTools.mangohud}
                            label={t('mangohud')}
                            colors={colors}
                            onChange={() => updateConfig({ enableMangoHud: !config.enableMangoHud })}
                        />
                    </SettingsRow>
                    <SettingsRow
                        colors={colors}
                        icon={<i className="fa-solid fa-rocket text-base"></i>}
                        title={t('gamemode')}
                        description={perfTools.gamemode ? t('gamemode_desc') : t('tool_not_installed').replace('{tool}', 'gamemoderun')}
                    >
                        <Toggle
                            checked={perfTools.gamemode && !!config.enableGameMode}
                            disabled={!perfTools.gamemode}
                            label={t('gamemode')}
                            colors={colors}
                            onChange={() => updateConfig({ enableGameMode: !config.enableGameMode })}
                        />
                    </SettingsRow>
                    {perfTools.wayland && (
                        <SettingsRow
                            colors={colors}
                            icon={<i className="fa-solid fa-display text-base"></i>}
                            title={t('native_wayland')}
                            description={t('native_wayland_desc')}
                        >
                            <Toggle
                                checked={!!config.nativeWayland}
                                label={t('native_wayland')}
                                colors={colors}
                                onChange={() => updateConfig({ nativeWayland: !config.nativeWayland })}
                            />
                        </SettingsRow>
                    )}
                </SettingsSection>
            )}
        </SettingsPage>
    );
}

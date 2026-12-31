import type { SettingsTabProps } from "./AccountTab";
import { useTranslation } from "../../../hooks/useTranslation";
import { SettingsPage, SettingsSection, SettingsRow, Toggle } from "./SettingsUI";
import { DiscordRow } from "./ConnectionRows";

export function SoundTab({ config, updateConfig, colors }: SettingsTabProps) {
    const { t } = useTranslation(config.language);

    return (
        <SettingsPage title={t('tab_sound')} colors={colors}>
            <SettingsSection title={t('audio_header')} colors={colors}>
                {[
                    { id: "clickSoundEnabled", label: t('click_sound'), icon: "fa-computer-mouse", desc: t('click_sound_desc') },
                    { id: "notificationSoundEnabled", label: t('notification_sound'), icon: "fa-bell", desc: t('notification_sound_desc') }
                ].map((item) => (
                    <SettingsRow
                        key={item.id}
                        colors={colors}
                        icon={<i className={`fa-solid ${item.icon} text-base`}></i>}
                        title={item.label}
                        description={item.desc}
                    >
                        <Toggle
                            checked={!!(config as any)[item.id]}
                            label={item.label}
                            colors={colors}
                            onChange={() => updateConfig({ [item.id]: !(config as any)[item.id] })}
                        />
                    </SettingsRow>
                ))}
            </SettingsSection>

            <SettingsSection colors={colors}>
                <DiscordRow config={config} updateConfig={updateConfig} colors={colors} />
            </SettingsSection>
        </SettingsPage>
    );
}

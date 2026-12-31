import React, { useEffect } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "../../hooks/useTranslation";
import { Icons } from "../ui/Icons";
import { useMotionPreset } from "../../lib/motion";
import { apiUrl } from "../../lib/apiBase";
import rLogo from "../../assets/r.png";
import samPhoto from "../../assets/team/sam.png";
import pumpkinsPhoto from "../../assets/team/Pumpkins.jpg";
import joPhoto from "../../assets/team/jo.png";

const DISCORD_URL = "https://discord.com/invite/PewhYEehFQ";
const SOURCE_URL = "https://github.com/catlab-design/realitylauncher-client";

// Same people, photos and order as the team section of the website.
const TEAM = [
    { key: "sam", name: "Sam", photo: samPhoto },
    { key: "pumpkins", name: "Pumpkins", photo: pumpkinsPhoto },
    { key: "jo", name: "Jo", photo: joPhoto },
] as const;

interface Partner {
    id: string;
    name: string;
    description?: string | null;
    descriptionTh?: string | null;
    imageUrl: string;
    websiteUrl?: string | null;
    socials?: string | null;
}

const openExternal = (url: string) => (window as any).api?.openExternal(url);

function partnerUrl(partner: Partner): string | null {
    if (partner.websiteUrl) return partner.websiteUrl;
    try {
        return JSON.parse(partner.socials || "null")?.[0]?.link ?? null;
    } catch {
        return null;
    }
}

export function About({ colors, config }: { colors: any; config?: { language?: "th" | "en" } }) {
    const { t } = useTranslation(config?.language);
    const [version, setVersion] = React.useState("v0.3.5");
    const [partners, setPartners] = React.useState<Partner[]>(() => {
        try {
            const cached = localStorage.getItem("cached_partners");
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });

    useEffect(() => {
        fetch(apiUrl("/partners", { t: String(Date.now()) }))
            .then(res => res.ok ? res.json() : Promise.reject("Status not OK"))
            .then(data => {
                if (Array.isArray(data)) {
                    setPartners(data);
                    localStorage.setItem("cached_partners", JSON.stringify(data));
                }
            })
            .catch(err => console.error("Failed to fetch partners:", err));
    }, []);

    useEffect(() => {
        (window as any).api?.getAppVersion()?.then((v: string) => {
            setVersion(`v${v}`);
        }).catch(() => {
            setVersion("v0.3.5");
        });
    }, []);

    const m = useMotionPreset();
    const text = { color: colors.onSurface };
    const muted = { color: colors.onSurfaceVariant };

    return (
        <motion.div variants={m.fadeIn} {...m.states} className="no-drag mx-auto w-full max-w-4xl space-y-16 pb-8 pt-4 text-center">
            <header className="flex flex-col items-center gap-2">
                <img src={rLogo} alt="Reality" className="h-20 w-20 object-contain" />
                <h1 className="font-display text-4xl" style={text}>Reality Launcher</h1>
                <p className="text-base tabular-nums" style={muted}>{version}</p>
            </header>

            <section>
                <h2 className="font-display mb-6 text-3xl" style={text}>{t('about_dev_team')} Reality</h2>
                <div className="grid grid-cols-3 gap-6">
                {TEAM.map((member) => (
                    <div key={member.key} className="flex flex-col items-center gap-1">
                        {/* Inline radius: the stylesheet squares off .rounded-full. */}
                        <img src={member.photo} alt={member.name} className="h-32 w-32 object-cover" style={{ borderRadius: "50%" }} />
                        <h3 className="mt-3 text-2xl" style={text}>{member.name}</h3>
                        <p className="text-base" style={muted}>{t(`about_team_${member.key}_role`)}</p>
                    </div>
                ))}
                </div>
            </section>

            <section>
                <h2 className="font-display mb-6 text-3xl" style={text}>{t('about_partners_title')}</h2>
                <div className="flex flex-wrap items-center justify-center gap-x-14 gap-y-8">
                {partners.map((partner) => {
                    const url = partnerUrl(partner);
                    // A wide wordmark already says the name.
                    const wordmark = /^(rdcw|platoonlabs)$/i.test(partner.name);
                    return (
                        <button
                            key={partner.id}
                            type="button"
                            disabled={!url}
                            onClick={() => url && openExternal(url)}
                            className="flex h-12 items-center gap-3 transition-opacity enabled:hover:opacity-70"
                        >
                            <img src={partner.imageUrl} alt={partner.name} className={wordmark ? "h-10 max-w-48 object-contain" : "h-11 max-w-16 object-contain"} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                            {!wordmark && <span className="text-xl font-semibold" style={text}>{partner.name}</span>}
                        </button>
                    );
                })}
                </div>
            </section>

            <footer className="space-y-3">
                <div className="flex flex-wrap justify-center gap-3">
                    <button type="button" onClick={() => openExternal(SOURCE_URL)} className="flex h-12 items-center gap-2.5 rounded-sm px-6 text-base font-semibold transition-[filter] hover:brightness-105" style={{ backgroundColor: colors.secondary, color: "#111" }}>
                        <Icons.ExternalLink className="h-4 w-4" />
                        {t('about_open_source')}
                    </button>
                    <button type="button" onClick={() => openExternal(DISCORD_URL)} className="flex h-12 items-center gap-2.5 rounded-sm px-6 text-base font-semibold transition-[filter] hover:brightness-95" style={{ backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface }}>
                        <Icons.Discord className="h-5 w-5" />
                        Discord
                    </button>
                </div>
                <p className="text-lg" style={text}>{t('about_api_thanks')}</p>
                <p className="text-sm" style={muted}>{t('about_made_in')} · {t('about_copyright')}</p>
            </footer>
        </motion.div>
    );
}

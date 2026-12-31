import { useEffect, useMemo, useState } from "react";
import appBanner from "../../../assets/banner.png";
import { type GameInstance, type Server } from "../../../types/launcher";
import { getServerAddress, splitServerAddress } from "../ServerItem";
import { getLoaderLabel } from "../ModPackTabs/helpers";

interface Status {
    online: boolean;
    players: { online: number; max: number } | null;
}

const PING_INTERVAL_MS = 60_000;

// Survives tab switches; each entry is replaced by the next ping.
const statusCache: Record<string, Status> = {};

export interface ServerEntry {
    server: Server;
    installed?: GameInstance;
}

/** Joined servers that have an address, with live status from a ping (same source as the Servers tab). */
export function ServersNow({ entries, labels, onOpen, onJoin, colors }: {
    entries: ServerEntry[];
    labels: { title: string; join: string; install: string; offline: string; playersOnline: string };
    onOpen: (server: Server) => void;
    onJoin: (entry: ServerEntry) => void;
    colors: any;
}) {
    // Servers without an address on the API: the first entry of the installed pack's own server list.
    const [savedAddress, setSavedAddress] = useState<Record<string, string>>({});
    useEffect(() => {
        let cancelled = false;
        const missing = entries.filter(({ server, installed }) => installed && !getServerAddress(server as any));
        Promise.all(missing.map(async ({ server, installed }) => {
            try {
                const list = await window.api?.instanceSavedServers?.(installed!.id);
                const ip = list?.find((s) => s?.ip?.trim())?.ip.trim();
                return ip ? ([server.id, ip] as const) : null;
            } catch {
                return null;
            }
        })).then((found) => {
            if (!cancelled) setSavedAddress(Object.fromEntries(found.filter((x) => x !== null)));
        });
        return () => { cancelled = true; };
    }, [entries]);

    const targets = useMemo(
        () => entries.flatMap((entry) => {
            const address = getServerAddress(entry.server as any) || savedAddress[entry.server.id];
            return address ? [{ ...entry, address }] : [];
        }),
        [entries, savedAddress],
    );

    const [statusById, setStatusById] = useState<Record<string, Status>>(() => ({ ...statusCache }));
    useEffect(() => {
        let cancelled = false;
        const pingAll = () => {
            for (const { server, address } of targets) {
                const { host, port } = splitServerAddress(address);
                Promise.resolve()
                    .then(() => window.api?.serverPing(host, port))
                    .then(
                        (res): Status => ({ online: !!res?.online, players: res?.players ?? null }),
                        (): Status => ({ online: false, players: null }),
                    )
                    .then((status) => {
                        statusCache[server.id] = status;
                        if (!cancelled) setStatusById((prev) => ({ ...prev, [server.id]: status }));
                    });
            }
        };
        pingAll();
        const timer = setInterval(pingAll, PING_INTERVAL_MS);
        return () => { cancelled = true; clearInterval(timer); };
    }, [targets]);

    if (targets.length === 0) return null;

    return (
        <div>
            <h2 className="font-display mb-3 text-2xl" style={{ color: colors.onSurface }}>{labels.title}</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {targets.map(({ server, installed }) => {
                    const status = statusById[server.id];
                    const loader = installed?.loader || server.loaderType;
                    const version = installed?.minecraftVersion || server.minecraftVersion;
                    return (
                        <div
                            key={server.id}
                            onClick={() => onOpen(server)}
                            className="flex h-32 cursor-pointer overflow-hidden rounded-sm transition-[filter] hover:brightness-95"
                            style={{ backgroundColor: colors.surfaceContainer }}
                        >
                            <img
                                src={installed?.banner || server.bannerUrl || appBanner}
                                alt=""
                                aria-hidden="true"
                                draggable={false}
                                className="h-full w-36 shrink-0 object-cover"
                            />
                            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-4">
                                <p className="truncate text-lg font-medium" style={{ color: colors.onSurface }}>{server.name}</p>
                                <p className="truncate text-sm" style={{ color: colors.onSurfaceVariant }}>
                                    {loader ? getLoaderLabel(loader) : ""} {version}
                                </p>
                                <div className="mt-1 flex h-10 items-center justify-between gap-3">
                                    {status ? (
                                        <p className="flex min-w-0 items-center gap-2 text-sm font-medium" style={{ color: status.online ? "#16a34a" : colors.onSurfaceVariant }}>
                                            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-current" />
                                            <span className="truncate">
                                                {status.online
                                                    ? status.players && `${status.players.online} / ${status.players.max} ${labels.playersOnline}`
                                                    : labels.offline}
                                            </span>
                                        </p>
                                    ) : (
                                        <span className="h-3 w-24 animate-pulse rounded-sm" style={{ backgroundColor: colors.surfaceContainerHighest }} />
                                    )}
                                    {status?.online && (
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); onJoin({ server, installed }); }}
                                            className="h-10 shrink-0 rounded-sm px-5 text-sm font-semibold transition-[filter] hover:brightness-105"
                                            style={{ backgroundColor: colors.secondary, color: "#111" }}
                                        >
                                            {installed ? labels.join : labels.install}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

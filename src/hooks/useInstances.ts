import { useState, useEffect, useCallback, useRef } from "react";
import toast from "react-hot-toast";
import { boostErrorText } from "../lib/boost";
import type { GameInstance, Server, AuthSession } from "../types/launcher";

let _instancesCache: GameInstance[] | null = null;
let _joinedServersCache: Server[] | null = null;
const RUNNING_STATUS_CHECK_CONCURRENCY = 8;

interface UseInstancesProps {
    session?: AuthSession | null;
    t: any;
    isActive?: boolean;
    selectedInstance?: GameInstance | null;
    setSelectedInstance?: (instance: GameInstance | null | ((prev: GameInstance | null) => GameInstance | null)) => void;
}

function sameStringArray(a?: string[], b?: string[]) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    return a.every((value, index) => value === b[index]);
}

function isSameInstanceSnapshot(a: GameInstance, b: GameInstance) {
    return (
        a.id === b.id &&
        a.name === b.name &&
        a.icon === b.icon &&
        a.minecraftVersion === b.minecraftVersion &&
        a.loader === b.loader &&
        a.loaderVersion === b.loaderVersion &&
        a.createdAt === b.createdAt &&
        a.lastPlayedAt === b.lastPlayedAt &&
        a.totalPlayTime === b.totalPlayTime &&
        a.javaPath === b.javaPath &&
        a.ramMB === b.ramMB &&
        a.javaArguments === b.javaArguments &&
        a.jvmPreset === b.jvmPreset &&
        a.gameDirectory === b.gameDirectory &&
        a.modpackId === b.modpackId &&
        a.modpackVersionId === b.modpackVersionId &&
        a.cloudId === b.cloudId &&
        a.autoUpdate === b.autoUpdate &&
        a.banner === b.banner &&
        sameStringArray(a.lockedMods, b.lockedMods)
    );
}

async function syncRunningInstanceIds(instances: GameInstance[]) {
    const api = window.api;
    if (!api?.isGameRunning || instances.length === 0) {
        return new Set<string>();
    }

    const runningIds = new Set<string>();
    let cursor = 0;
    const workerCount = Math.min(RUNNING_STATUS_CHECK_CONCURRENCY, instances.length);

    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < instances.length) {
            const instance = instances[cursor++];
            try {
                if (await api.isGameRunning(instance.id)) {
                    runningIds.add(instance.id);
                }
            } catch {}
        }
    });

    await Promise.all(workers);
    return runningIds;
}

function mergeWithOwnedServers(owned: any[], member: any[]): Server[] {
    const merged = [...(owned || []), ...(member || [])];
    return merged.filter((v: Server, i: number, a: Server[]) => a.findIndex(t => t.id === v.id) === i);
}

export function useInstances({ session, t, isActive, selectedInstance, setSelectedInstance }: UseInstancesProps) {
    const [instances, setInstances] = useState<GameInstance[]>(_instancesCache ?? []);
    const [isLoading, setIsLoading] = useState(_instancesCache === null);
    const [playingInstances, setPlayingInstances] = useState<Set<string>>(new Set());
    const [joinedServers, setJoinedServers] = useState<Server[]>(_joinedServersCache ?? []);
    const [loadingServers, setLoadingServers] = useState(false);
    const hasLoadedRef = useRef(_instancesCache !== null);
    const hasLoadedJoinedServersRef = useRef(_joinedServersCache !== null);
    const wasActiveRef = useRef(isActive);

    const loadInstances = useCallback(async () => {
        if (!hasLoadedRef.current) {
            setIsLoading(true);
        }
        try {
            const allInstances = await window.api?.instancesList?.(0, 1000);
            if (allInstances) {
                _instancesCache = allInstances;
                setInstances(allInstances);
                hasLoadedRef.current = true;
            }
        } catch (error) {
            console.error("[useInstances] Failed to load instances:", error);
        } finally {
            setIsLoading(false);
        }
    }, []);

    const loadJoinedServers = useCallback(async () => {
        if (!hasLoadedJoinedServersRef.current) {
            setLoadingServers(true);
        }
        try {
            const result = await (window.api as any)?.instancesGetJoinedServers?.();
            if (result?.ok && result.data) {
                const unique = mergeWithOwnedServers(result.data.owned, result.data.member);
                _joinedServersCache = unique;
                hasLoadedJoinedServersRef.current = true;
                setJoinedServers(unique);
            } else if (result?.error) {
                hasLoadedJoinedServersRef.current = true;
                const errMsg = typeof result.error === 'string' ? result.error : '';
                if (errMsg.includes("401") || errMsg.includes("Unauthorized")) {
                    console.warn("[useInstances] Session expired, user needs to re-login");
                } else if (!errMsg.includes("Not logged in")) {
                    console.error("[useInstances] Failed to fetch joined servers:", errMsg);
                }
            }
        } catch (e) {
            console.error("Failed to fetch joined servers", e);
            hasLoadedJoinedServersRef.current = true;
        } finally {
            setLoadingServers(false);
        }
    }, []);

    useEffect(() => {
        loadJoinedServers();
        loadInstances();

        const cleanup = window.api?.onInstancesUpdated?.(() => {
            console.log("[useInstances] Instances updated event received, reloading...");
            loadInstances();
        });

        return () => cleanup?.();
    }, [session, loadJoinedServers, loadInstances]);

    // ModPack stays mounted while hidden, so refresh on every return (as the old remount did).
    // hasLoadedRef keeps these background reloads from showing the loading state.
    useEffect(() => {
        if (isActive && !wasActiveRef.current) {
            loadInstances();
            loadJoinedServers();
        }
        wasActiveRef.current = isActive;
    }, [isActive, loadInstances, loadJoinedServers]);

    useEffect(() => {
        if (selectedInstance && setSelectedInstance && instances.length > 0) {
            const fresh = instances.find(i => i.id === selectedInstance.id);
            if (fresh && !isSameInstanceSnapshot(fresh, selectedInstance)) {
                console.log("[useInstances] Updating selected instance with fresh data");
                setSelectedInstance(fresh);
            }
        }
    }, [instances, selectedInstance, setSelectedInstance]);

    useEffect(() => {
        if (instances.length === 0) {
            setPlayingInstances(prev => (prev.size === 0 ? prev : new Set()));
            return;
        }

        let cancelled = false;
        const syncStatuses = async () => {
            const runningIds = await syncRunningInstanceIds(instances);
            if (cancelled) return;
            setPlayingInstances(runningIds);
        };
        syncStatuses();
        return () => {
            cancelled = true;
        };
    }, [instances]);

    useEffect(() => {
        const removeStartedListener = (window.api as any).onGameStarted((data: any) => {
            console.log("[useInstances] Game Started Event:", data);
            setPlayingInstances(prev => new Set(prev).add(data.instanceId));
        });

        const removeStoppedListener = (window.api as any).onGameStopped((data: any) => {
            console.log("[useInstances] Game Stopped Event:", data);
            setPlayingInstances(prev => {
                const newSet = new Set(prev);
                newSet.delete(data.instanceId);
                return newSet;
            });
        });

        return () => {
            removeStartedListener?.();
            removeStoppedListener?.();
        };
    }, []);

    const handleDelete = async (id: string) => {
        _instancesCache = null;
        setInstances(prev => prev.filter(inst => inst.id !== id));
        try {
            const success = await window.api?.instancesDelete?.(id);
            if (success) {
                toast.success(t('instance_delete_success'));
            } else {
                toast.error(t('instance_delete_failed'));
                loadInstances();
            }
        } catch (error) {
            toast.error(t('error_occurred'));
            loadInstances();
        }
    };

    const handleDuplicate = async (id: string) => {
        try {
            const newInstance = await window.api?.instancesDuplicate?.(id);
            if (newInstance) {
                toast.success(t('instance_created_success'));
                _instancesCache = null;
                loadInstances();
            }
        } catch (error) {
            toast.error(t('error_occurred'));
        }
    };

    /** Shows the change at once; resolves to whether it was saved, and undoes it if not. */
    const handleUpdate = async (id: string, updates: Partial<GameInstance>): Promise<boolean> => {
        const undo = async (message: string) => {
            const freshInstances = await window.api?.instancesList?.();
            if (freshInstances) {
                setInstances(freshInstances);
                const saved = freshInstances.find((inst: GameInstance) => inst.id === id);
                if (saved && selectedInstance?.id === id) setSelectedInstance?.(saved);
            }
            toast.error(message);
            return false;
        };
        setInstances(prev => prev.map(inst =>
            inst.id === id ? { ...inst, ...updates } : inst
        ));
        if (selectedInstance?.id === id && setSelectedInstance) {
             (setSelectedInstance as any)((prev: any) => prev ? { ...prev, ...updates } : prev);
        }
        try {
            const success = await window.api?.instancesUpdate?.(id, updates);
            if (success) {
                setInstances(prev => prev.map(inst => inst.id === id ? success : inst));
                if (selectedInstance?.id === id && setSelectedInstance) (setSelectedInstance as any)(success);
                return true;
            }
            return await undo(t('save_failed'));
        } catch (error) {
            const known = boostErrorText(error);
            return await undo(known ? t(...known) : t('save_failed'));
        }
    };

    const handleOpenFolder = async (id: string) => {
        await window.api?.instancesOpenFolder?.(id);
    };

    return {
        instances,
        isLoading,
        playingInstances,
        joinedServers,
        loadingServers,
        loadInstances,
        loadJoinedServers,
        handleDelete,
        handleDuplicate,
        handleUpdate,
        handleOpenFolder,
        setInstances,
        setPlayingInstances
    };
}

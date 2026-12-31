import { useEffect, useMemo, useState } from "react";
import type { ContentItem, DatapackItem, ModInfo } from "../components/tabs/ModPackTabs/types";
import { stableFileName } from "../components/tabs/ModPackTabs/helpers";

type Installed = ModInfo | ContentItem | DatapackItem;

const toRequest = (item: Installed) => ({
    filename: stableFileName(item.filename),
    worldName: (item as Partial<DatapackItem>).worldName,
    version: item.version,
    installedVersionId: item.installedVersionId,
    modrinthProjectId: item.modrinthProjectId,
    curseforgeProjectId: item.curseforgeProjectId,
    // Not read by the check: makes a replaced file a new question.
    size: item.size,
});

const canCheck = (item: Installed) =>
    Boolean(
        (item.modrinthProjectId || item.curseforgeProjectId) &&
            (item.version?.trim() || item.installedVersionId?.trim()),
    );

/**
 * Asks once for all shown rows whether they have an update.
 * The returned function gives null while the answer is not known.
 */
export function useContentUpdates(
    instanceId: string,
    contentType: "mod" | "resourcepack" | "shader" | "datapack",
    shown: Installed[],
    minecraftVersion?: string,
    loader?: string,
): (item: Installed) => boolean | null {
    const [answers, setAnswers] = useState<Record<string, boolean>>({});
    const scope = [instanceId, contentType, minecraftVersion, loader].join("|");
    const keyOf = (item: Installed) => scope + JSON.stringify(toRequest(item));

    const request = JSON.stringify(shown.filter(canCheck).map(toRequest));
    const items = useMemo(() => JSON.parse(request) as ReturnType<typeof toRequest>[], [request]);

    useEffect(() => {
        if (items.length === 0) return;
        let cancelled = false;
        const save = (result: boolean[]) => {
            if (cancelled) return;
            const fresh = Object.fromEntries(
                items.map((item, i) => [scope + JSON.stringify(item), result[i] ?? false]),
            );
            setAnswers((old) => ({ ...old, ...fresh }));
        };
        window.api
            ?.contentCheckUpdates(instanceId, contentType, items, minecraftVersion, loader)
            .then(save, () => save([]));
        return () => {
            cancelled = true;
        };
    }, [items, scope]);

    return (item) => answers[keyOf(item)] ?? null;
}

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useStableCallback } from "./useStableCallback";

/**
 * Files dropped on the window. Tauri takes file drops over, so the page's own
 * `drop` event never carries a path. Returns whether files hover over the window.
 */
export function useFileDrop(active: boolean, onDrop: (paths: string[]) => void): boolean {
    const [isDragging, setIsDragging] = useState(false);
    const drop = useStableCallback(onDrop);

    useEffect(() => {
        if (!active) return;
        const listeners = [
            listen<{ paths: string[] }>("tauri://drag-enter", ({ payload }) => setIsDragging(payload.paths.length > 0)),
            listen("tauri://drag-leave", () => setIsDragging(false)),
            listen<{ paths: string[] }>("tauri://drag-drop", ({ payload }) => {
                setIsDragging(false);
                if (payload.paths.length > 0) drop(payload.paths);
            }),
        ];
        return () => {
            setIsDragging(false);
            for (const listener of listeners) void listener.then((unlisten) => unlisten());
        };
    }, [active, drop]);

    return isDragging;
}

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { pageReady } from "../../lib/pageReady";

const COVER_MS = 110;
const REVEAL_MS = 160;
/** The panel waits this long at most for a page that is still loading. */
const MAX_WAIT_MS = 600;
const BEFORE = "translateX(-101%)";
const COVERED = "translateX(0%)";
const AFTER = "translateX(101%)";

/**
 * Page switch: a panel of the theme colour sweeps over the page from the sidebar and off on the
 * other side once the new page has loaded. Returns the tab to show, which follows `tab` once the panel covers the old page.
 */
export function usePageSweep(tab: string, color: string, reduced: boolean, mainRef: RefObject<HTMLElement | null>) {
    const [shown, setShown] = useState(tab);
    const panelRef = useRef<HTMLDivElement>(null);
    const running = useRef<Animation | null>(null);

    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (reduced || document.hidden || !panel) {
            running.current?.cancel();
            running.current = null;
            setShown(tab);
            return;
        }
        if (tab === shown && !running.current) return;

        let replaced = false;
        const move = async (from: string, to: string, duration: number, easing: string) => {
            const previous = running.current;
            const animation = panel.animate({ transform: [from, to] }, { duration, easing, fill: "forwards" });
            running.current = animation;
            previous?.cancel();
            await animation.finished;
        };
        const sweep = async () => {
            // A click during a sweep carries on from where the panel is.
            const from = running.current ? getComputedStyle(panel).transform : BEFORE;
            await move(from, COVERED, COVER_MS, "cubic-bezier(0.5, 0, 0.3, 1)");
            if (replaced) return;
            setShown(tab);
            if (mainRef.current) await pageReady(mainRef.current, tab, MAX_WAIT_MS, () => replaced);
            if (replaced) return;
            await move(COVERED, AFTER, REVEAL_MS, "cubic-bezier(0.6, 0, 0.2, 1)");
            if (replaced) return;
            running.current?.cancel();
            running.current = null;
        };
        // `finished` rejects when a newer sweep takes over.
        sweep().catch(() => {});
        return () => {
            replaced = true;
        };
        // `shown` changes in the middle of a sweep and must not restart it.
    }, [tab, reduced]);

    const sweep = (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[25] overflow-hidden">
            <div ref={panelRef} className="h-full w-full" style={{ backgroundColor: color, transform: BEFORE }} />
        </div>
    );
    return { shownTab: reduced ? tab : shown, sweep };
}

import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Element the app shell places over the content area, beside the sidebar and below the title bar. */
export const PAGE_OVERLAY_ID = "page-overlay-root";

/** Shows the auth screens as a page of the app instead of a popup over it. */
export function InPage({ children }: { children: ReactNode }) {
    const [target, setTarget] = useState<HTMLElement | null>(null);
    // Looked up after each render: the shell may mount after this component does.
    useLayoutEffect(() => setTarget(document.getElementById(PAGE_OVERLAY_ID)));
    return target ? createPortal(children, target) : null;
}

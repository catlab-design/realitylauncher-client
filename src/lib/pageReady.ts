/** Loading marks smaller than this are status dots and button spinners, not a page that is loading. */
const MIN_MARK_PX = 24;
const READY_FRAMES = 2;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const backgrounds = new Map<string, HTMLImageElement>();

function backgroundLoaded(element: HTMLElement): boolean {
    const url = element.style.backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
    if (!url) return true;
    let image = backgrounds.get(url);
    if (!image) {
        image = new Image();
        image.src = url;
        backgrounds.set(url, image);
    }
    return image.complete;
}

function isLoading(root: HTMLElement): boolean {
    const view = root.getBoundingClientRect();
    const onScreen = (element: Element, min = 1) => {
        const box = element.getBoundingClientRect();
        return box.width >= min && box.bottom > view.top && box.top < view.bottom && box.right > view.left && box.left < view.right;
    };
    for (const mark of root.querySelectorAll(".animate-spin, .animate-skeleton-wave, .animate-pulse")) {
        if (onScreen(mark, MIN_MARK_PX)) return true;
    }
    for (const image of root.querySelectorAll("img")) {
        if (!image.complete && onScreen(image)) return true;
    }
    for (const element of root.querySelectorAll<HTMLElement>('[style*="url("]')) {
        if (onScreen(element) && !backgroundLoaded(element)) return true;
    }
    return false;
}

/** Entrance animations jump to their end, so the page is complete when it comes into view. */
function finishEntrances(root: HTMLElement) {
    for (const animation of root.getAnimations({ subtree: true })) {
        if (animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
}

/**
 * Resolves when the page of `tab` (`data-page`) has replaced the old one and nothing on its visible
 * part is loading any more, or after `maxMs`.
 */
export async function pageReady(root: HTMLElement, tab: string, maxMs: number, stopped: () => boolean) {
    const start = performance.now();
    let calm = 0;
    while (calm < READY_FRAMES && performance.now() - start < maxMs && !stopped()) {
        await nextFrame();
        finishEntrances(root);
        calm = !root.querySelector(`[data-page="${tab}"]`) || isLoading(root) ? 0 : calm + 1;
    }
    backgrounds.clear();
}

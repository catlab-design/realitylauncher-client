import { flushSync } from "react-dom";

const GROW_MS = 320;
/** The things of the page that closes leave first. */
const LEAVE_MS = 120;
/** The page that opens comes in at the end. */
const ENTER_MS = 140;
const HANDOVER_MS = 90;
const MAX_DECODE_MS = 150;
const GROW: KeyframeAnimationOptions = { duration: GROW_MS, easing: "cubic-bezier(0.3, 0, 0.1, 1)", fill: "both" };
const LEAVE: KeyframeAnimationOptions = { duration: LEAVE_MS, easing: "ease-out", fill: "both" };

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Where the shared things are, on the card or in the header. */
interface Places {
    box: Box;
    art: Box;
    icon: Box;
    name: Box;
    nameSize: number;
}

/** What `expandCard` leaves behind for the way back. */
let opened: { id: string; picture: HTMLImageElement; scrollTop: number } | null = null;
let opening = false;

/** Position without the transforms of the entrance animations. */
function boxInside(element: HTMLElement, root: HTMLElement): Box {
    let x = 0;
    let y = 0;
    for (let at: HTMLElement | null = element; at && at !== root; at = at.offsetParent as HTMLElement | null) {
        x += at.offsetLeft;
        y += at.offsetTop;
    }
    return { x, y, width: element.offsetWidth, height: element.offsetHeight };
}

function place(element: HTMLElement, box: Box) {
    Object.assign(element.style, {
        position: "absolute",
        margin: "0",
        left: `${box.x}px`,
        top: `${box.y}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        maxWidth: "none",
        transformOrigin: "0 0",
    });
}

function copyAt<T extends HTMLElement>(element: T, box: Box): T {
    const copy = element.cloneNode(true) as T;
    place(copy, box);
    return copy;
}

/** Where `background-size: cover` puts the whole picture around `box`. */
function coverBox(box: Box, picture: HTMLImageElement): Box {
    const scale = Math.max(box.width / picture.naturalWidth, box.height / picture.naturalHeight);
    const width = picture.naturalWidth * scale;
    const height = picture.naturalHeight * scale;
    return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

/** Transform that shows an element placed at `end` where `at` is. */
const shift = (at: Box, end: Box, scale: number | string) => `translate(${at.x - end.x}px, ${at.y - end.y}px) scale(${scale})`;

const fontSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize);

function boxIn(host: HTMLElement, element: Element): Box {
    const origin = host.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height };
}

function cardParts(card: HTMLElement | null | undefined) {
    const art = card?.querySelector<HTMLElement>("[data-card-art]");
    const icon = card?.querySelector<HTMLElement>("[data-card-icon]");
    const name = card?.querySelector<HTMLElement>("h3");
    return card && art && icon && name ? { card, art, icon, name } : null;
}

function heroParts(page: HTMLElement | null | undefined) {
    const hero = page?.querySelector<HTMLElement>("[data-instance-hero]");
    const icon = hero?.querySelector<HTMLElement>("[data-hero-icon]");
    const name = hero?.querySelector<HTMLElement>("h2");
    return page && hero && icon && name ? { page, hero, icon, name } : null;
}

/** Text, shade and buttons of a card as they are now (a copy is not hovered); not what `morph` moves. */
function cardFace(card: HTMLElement, box: Box): HTMLElement {
    const face = copyAt(card, box);
    Object.assign(face.style, { backgroundImage: "none", backgroundColor: "transparent" });
    face.querySelector("[data-card-art]")?.remove();
    const actions = card.querySelector<HTMLElement>("[data-card-actions]");
    const actionsCopy = face.querySelector<HTMLElement>("[data-card-actions]");
    if (actions && actionsCopy) {
        const { gridTemplateRows, opacity } = getComputedStyle(actions);
        Object.assign(actionsCopy.style, { gridTemplateRows, opacity, transition: "none" });
    }
    for (const part of face.querySelectorAll<HTMLElement>("[data-card-icon], h3")) part.style.visibility = "hidden";
    return face;
}

type CardParts = NonNullable<ReturnType<typeof cardParts>>;
type HeroParts = NonNullable<ReturnType<typeof heroParts>>;

function cardPlaces(host: HTMLElement, { card, art, icon, name }: CardParts, picture: HTMLImageElement): Places {
    return { box: boxIn(host, card), art: coverBox(boxIn(host, art), picture), icon: boxIn(host, icon), name: boxIn(host, name), nameSize: fontSize(name) };
}

function heroPlaces(host: HTMLElement, { hero, icon, name }: HeroParts, picture: HTMLImageElement): Places {
    const box = boxIn(host, hero);
    const inHero = (element: HTMLElement): Box => {
        const inside = boxInside(element, hero);
        return { ...inside, x: inside.x + box.x, y: inside.y + box.y };
    };
    return { box, art: coverBox(box, picture), icon: inHero(icon), name: inHero(name), nameSize: fontSize(name) };
}

/** Copies of the header's icon and name, taken while it is on screen. */
function heroCopies({ icon, name }: HeroParts, at: Places) {
    const iconCopy = copyAt(icon, at.icon);
    Object.assign(iconCopy.style, { opacity: "1", color: "#fff" });
    const nameCopy = copyAt(name, at.name);
    nameCopy.style.color = getComputedStyle(name).color;
    return { icon: iconCopy, name: nameCopy };
}

interface Morph {
    main: HTMLElement;
    host: HTMLElement;
    picture: HTMLImageElement;
    card: Places;
    hero: Places;
    copies: { icon: HTMLElement; name: HTMLElement };
    cardName: HTMLElement;
    /** Copies of what closes: the rest of the page, and what lies on the shared picture. */
    oldPage: HTMLElement;
    oldFace: HTMLElement;
    newPage: HTMLElement;
    /** On the way back: the face of the card, so the copy ends as the card itself. */
    newFace?: HTMLElement;
    /** The header shows no picture of its own, so the way back brings it in softly. */
    plainHero?: boolean;
}

/** Moves picture, icon and name between the card and the header, both ways along the same path. */
function morph({ main, host, picture, card, hero, copies, cardName, oldPage, oldFace, newPage, newFace, plainHero }: Morph) {
    const back = !!newFace;
    const layer = document.createElement("div");
    layer.className = "pointer-events-none absolute inset-0 z-[25] overflow-hidden";
    layer.setAttribute("aria-hidden", "true");

    const frame = document.createElement("div");
    frame.className = "absolute inset-0";
    const art = picture.cloneNode() as HTMLImageElement;
    art.removeAttribute("class");
    place(art, hero.art);
    const shade = document.createElement("div");
    place(shade, hero.box);
    shade.style.backgroundImage = "linear-gradient(to top, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0.3) 45%, rgba(0,0,0,0) 80%)";
    frame.append(art, shade);
    const smallName = copyAt(cardName, { ...card.name, x: hero.name.x, y: hero.name.y });
    layer.append(oldPage, frame, oldFace, ...(newFace ? [newFace] : []), copies.icon, copies.name, smallName);
    host.append(layer);

    const { width, height } = host.getBoundingClientRect();
    const clip = ({ box }: Places) => `inset(${box.y}px ${width - box.x - box.width}px ${height - box.y - box.height}px ${box.x}px)`;
    const way = <T,>(onCard: T, inHero: T) => (back ? [inHero, onCard] : [onCard, inHero]);
    // The two names have different fonts; they change over while the text is small.
    const change: KeyframeAnimationOptions = back ? { ...LEAVE, delay: GROW_MS - LEAVE_MS } : LEAVE;

    frame.animate({ clipPath: way(clip(card), clip(hero)) }, GROW);
    if (back && plainHero) frame.animate({ opacity: [0, 1] }, LEAVE);
    art.animate({ transform: way(shift(card.art, hero.art, card.art.width / hero.art.width), "none") }, GROW);
    shade.animate({ opacity: way(0, 1), transform: way(shift(card.box, hero.box, `${card.box.width / hero.box.width}, ${card.box.height / hero.box.height}`), "none") }, GROW);
    copies.icon.animate({ transform: way(shift(card.icon, hero.icon, card.icon.width / hero.icon.width), "none") }, GROW);
    copies.name.animate({ transform: way(shift(card.name, hero.name, card.nameSize / hero.nameSize), "none") }, GROW);
    copies.name.animate({ opacity: way(0, 1) }, change);
    smallName.animate({ transform: way(shift(card.name, hero.name, 1), `scale(${hero.nameSize / card.nameSize})`) }, GROW);
    smallName.animate({ opacity: way(1, 0) }, change);
    oldFace.animate({ opacity: [1, 0] }, LEAVE);
    oldPage.animate({ opacity: [1, 0] }, LEAVE);
    const arrive: KeyframeAnimationOptions = { delay: GROW_MS - ENTER_MS, duration: ENTER_MS, easing: "ease-out", fill: "both" };
    const enter = newPage.animate({ opacity: [0, 1] }, arrive);
    newFace?.animate({ opacity: [0, 1] }, arrive);
    // The real header lies under the copy by now; only its buttons and facts are new.
    if (!back) layer.animate({ opacity: [1, 0] }, { delay: GROW_MS, duration: HANDOVER_MS, fill: "forwards" });

    // A hovered card moves its icon and name up. That starts once the copies have landed.
    if (back) newPage.style.pointerEvents = "none";

    const end = () => {
        clearTimeout(timer);
        newPage.style.pointerEvents = "";
        main.removeEventListener("wheel", end);
        enter.cancel();
        layer.remove();
    };
    const timer = setTimeout(end, back ? GROW_MS : GROW_MS + HANDOVER_MS);
    main.addEventListener("wheel", end, { passive: true });
}

/**
 * Opens an instance from its Library card: the picture, icon and name of the card grow into the
 * header of the detail page. `open` must render the page that has `[data-instance-page]`.
 */
export async function expandCard(card: HTMLElement, id: string, open: () => void) {
    if (opening) return;
    opened = null;
    const main = card.closest("main");
    const host = main?.parentElement;
    const library = card.closest<HTMLElement>("[data-library]");
    const parts = cardParts(card);
    const url = card.style.backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
    if (!main || !host || !library || !parts || !url) return open();

    const picture = new Image();
    picture.src = url;
    opening = true;
    // Already on the card, so this takes a few milliseconds; its size is needed below.
    await Promise.race([picture.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, MAX_DECODE_MS))]);
    opening = false;
    if (!card.isConnected) return;
    if (!picture.naturalWidth) return open();
    opened = { id, picture, scrollTop: main.scrollTop };

    const from = cardPlaces(host, parts, picture);
    const oldFace = cardFace(card, from.box);

    card.style.visibility = "hidden";
    const oldPage = copyAt(library, boxIn(host, library));
    card.style.visibility = "";

    flushSync(open);
    const detail = heroParts(main.querySelector<HTMLElement>("[data-instance-page]"));
    if (!detail) return;
    const hero = heroPlaces(host, detail, picture);
    morph({ main, host, picture, card: from, hero, copies: heroCopies(detail, hero), cardName: parts.name, oldPage, oldFace, newPage: detail.page });
}

/** The way back: the header shrinks into the card of instance `id`. `close` must render the Library. */
export function collapseToCard(id: string, close: () => void) {
    const detail = heroParts(document.querySelector<HTMLElement>("[data-instance-page]"));
    const main = detail?.page.closest("main");
    const host = main?.parentElement;
    const last = opened?.id === id ? opened : null;
    opened = null;
    const banner = detail?.hero.querySelector<HTMLImageElement>("[data-hero-art]");
    const picture = banner?.naturalWidth ? banner : last?.picture;
    if (!detail || !main || !host || !picture) return close();

    const hero = heroPlaces(host, detail, picture);
    const copies = heroCopies(detail, hero);
    const oldFace = copyAt(detail.hero, hero.box);
    oldFace.querySelector("[data-hero-art]")?.parentElement?.remove();
    for (const part of oldFace.querySelectorAll<HTMLElement>("[data-hero-icon], h2")) part.style.visibility = "hidden";
    detail.hero.style.visibility = "hidden";
    const oldPage = copyAt(detail.page, boxIn(host, detail.page));
    detail.hero.style.visibility = "";

    flushSync(close);
    const library = main.querySelector<HTMLElement>("[data-library]");
    main.scrollTop = last?.scrollTop ?? 0;
    const parts = cardParts(library?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"] > *`));
    if (!library || !parts) return;
    parts.card.scrollIntoView({ block: "nearest" });
    const card = cardPlaces(host, parts, picture);
    morph({ main, host, picture, card, hero, copies, cardName: parts.name, oldPage, oldFace, newPage: library, newFace: cardFace(parts.card, card.box), plainHero: picture !== banner });
}

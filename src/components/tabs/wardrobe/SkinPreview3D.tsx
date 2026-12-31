import React, { useEffect, useRef, useState } from "react";
import elytraAssetUrl from "../../../assets/elytra.png";

interface SkinPreview3DProps {
    skinUrl: string | null;
    variant: "classic" | "slim";
    backgroundColor?: string;
    width?: string | number;
    height?: string | number;
    onResetRotation?: (resetFn: () => void) => void;
    onSkinLoadStateChange?: (loading: boolean) => void;
    animationType?: SkinAnimationType;
    /** Build a 3D room around the player (theme-aware). */
    room?: { dark: boolean; accent: string } | null;
    /** Fixed camera zoom; by default it follows the height. */
    zoom?: number;
    /** Mouse wheel zoom; off where the wheel should keep scrolling the page. */
    allowZoom?: boolean;
}

export type SkinAnimationType =
    | "idle" | "walk" | "run" | "fly" | "swim" | "crouch"
    | "wave" | "punch" | "sit" | "dance" | "cheer";

export const SKIN_ANIMATIONS: { id: SkinAnimationType; label: string }[] = [
    { id: "idle", label: "Idle" },
    { id: "walk", label: "Walk" },
    { id: "run", label: "Run" },
    { id: "fly", label: "Fly" },
    { id: "swim", label: "Swim" },
    { id: "crouch", label: "Crouch" },
    { id: "wave", label: "Wave" },
    { id: "punch", label: "Punch" },
    { id: "sit", label: "Sit" },
    { id: "dance", label: "Dance" },
    { id: "cheer", label: "Cheer" },
];

// Custom poses built on FunctionAnimation; `t` is elapsed time scaled by the animation speed.
// Arms rotate outward with +z on the left and -z on the right; legs swing forward with -x.
const customAnimations: Partial<Record<SkinAnimationType, (player: any, t: number) => void>> = {
    sit: (player, t) => {
        const { skin } = player;
        player.position.y = -6;
        skin.leftLeg.rotation.set(-1.45, -0.15, 0);
        skin.rightLeg.rotation.set(-1.45, 0.15, 0);
        skin.leftArm.rotation.set(-0.55, 0, 0.05);
        skin.rightArm.rotation.set(-0.55, 0, -0.05);
        skin.head.rotation.y = Math.sin(t * 0.6) * 0.35;
        skin.head.rotation.x = Math.sin(t * 1.2) * 0.04;
    },
    dance: (player, t) => {
        const { skin } = player;
        const beat = t * 7;
        player.position.y = Math.abs(Math.sin(beat)) * 1.5;
        skin.body.rotation.z = Math.sin(beat) * 0.12;
        skin.head.rotation.z = Math.sin(beat) * 0.2;
        skin.leftArm.rotation.z = 1.9 + Math.sin(beat) * 0.6;
        skin.rightArm.rotation.z = -1.9 + Math.sin(beat) * 0.6;
        skin.leftLeg.rotation.x = Math.max(0, Math.sin(beat)) * -0.5;
        skin.rightLeg.rotation.x = Math.max(0, -Math.sin(beat)) * -0.5;
    },
    cheer: (player, t) => {
        const { skin } = player;
        const beat = t * 8;
        player.position.y = Math.abs(Math.sin(beat / 2)) * 2.5;
        skin.leftArm.rotation.z = 2.7 + Math.sin(beat) * 0.25;
        skin.rightArm.rotation.z = -2.7 - Math.sin(beat) * 0.25;
        skin.head.rotation.x = -0.25;
    },
};

const FALLBACK_ROTATION = 0;

let skinViewerModulePromise: Promise<any> | null = null;
let fallbackSkinDataUrl: string | null = null;

/**
 * Skins whose content cannot change under the same URL (picked files and Mojang textures), kept
 * for the session. Rust also keeps Mojang textures on disk. Other hosts are always re-fetched.
 */
const loadedSkins = new Map<string, HTMLImageElement>();
const MOJANG_TEXTURE = "https://textures.minecraft.net/texture/";

async function loadSkinImage(source: string): Promise<HTMLImageElement> {
    const mojang = source.startsWith(MOJANG_TEXTURE);
    // Outside the app, or if Rust cannot fetch it, the webview loads the URL itself.
    const src = mojang ? (await window.api?.skinImage?.(source).catch(() => null)) || source : source;
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
            if (mojang || source.startsWith("data:")) loadedSkins.set(source, image);
            resolve(image);
        };
        image.onerror = () => reject(new Error("Could not load skin image"));
        image.src = src;
    });
}

function loadSkinViewerModule() {
    if (!skinViewerModulePromise) {
        skinViewerModulePromise = import("skinview3d");
    }
    return skinViewerModulePromise;
}

function getFallbackSkinDataUrl(): string | null {
    if (fallbackSkinDataUrl || typeof document === "undefined") {
        return fallbackSkinDataUrl;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 64, 64);

    const fill = (color: string, x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    };

    
    fill("#c68642", 0, 0, 64, 64);
    fill("#f1c27d", 0, 0, 32, 16);
    fill("#2563eb", 16, 16, 24, 16);
    fill("#1f2937", 0, 16, 16, 16);
    fill("#f1c27d", 40, 16, 16, 16);
    fill("#1f2937", 16, 48, 16, 16);
    fill("#f1c27d", 32, 48, 16, 16);
    fill("#3f2a1d", 8, 0, 24, 8);
    fill("#111827", 16, 11, 2, 2);
    fill("#111827", 24, 11, 2, 2);

    fallbackSkinDataUrl = canvas.toDataURL("image/png");
    return fallbackSkinDataUrl;
}

import { addPreviewRoom, PREVIEW_ROOM_LIMITS } from "./previewRoom";

export const SkinPreview3D: React.FC<SkinPreview3DProps> = ({ 
    skinUrl, 
    variant, 
    backgroundColor = "#242424",
    width = "100%", 
    height = "100%",
    onResetRotation,
    onSkinLoadStateChange,
    animationType = "idle",
    room = null,
    zoom,
    allowZoom = true,
}) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const viewerRef = useRef<any | null>(null);
    const [viewerReady, setViewerReady] = useState(false);

    
    useEffect(() => {
        if (onResetRotation) {
            onResetRotation(() => {
                const viewer = viewerRef.current;
                if (viewer) {
                    viewer.controls.reset();
                    viewer.playerObject.rotation.set(0, FALLBACK_ROTATION, 0);
                }
            });
        }
    }, [onResetRotation]);

    
    const calcZoom = (h: number) => zoom ?? Math.min(0.95, Math.max(0.45, h / 620));

    useEffect(() => {
        let cancelled = false;
        let resizeObserver: ResizeObserver | null = null;

        const initViewer = async () => {
            if (!canvasRef.current || !containerRef.current) return;

            try {
                const { IdleAnimation, SkinViewer } = await loadSkinViewerModule();
                if (cancelled || !canvasRef.current || !containerRef.current) return;

                const cw = containerRef.current.clientWidth;
                const ch = containerRef.current.clientHeight;

                const viewer = new SkinViewer({
                    canvas: canvasRef.current,
                    width: cw,
                    height: ch,
                    zoom: calcZoom(ch),
                    fov: 60,
                    enableControls: true,
                    animation: new IdleAnimation(),
                    background: backgroundColor === "transparent" ? undefined : backgroundColor,
                });

                viewer.controls.enableZoom = allowZoom;
                viewer.controls.enablePan = false;
                viewer.autoRotate = false;
                viewerRef.current = viewer;
                setViewerReady(true);

                let firstResize = true;
                resizeObserver = new ResizeObserver(() => {
                    const container = containerRef.current;
                    if (!container || !viewerRef.current) return;
                    const w = container.clientWidth;
                    const h = container.clientHeight;
                    viewerRef.current.setSize(w, h);
                    viewerRef.current.zoom = calcZoom(h);
                    if (firstResize && viewerRef.current.controls) {
                        viewerRef.current.controls.saveState();
                        firstResize = false;
                    }
                });
                resizeObserver.observe(containerRef.current);
            } catch (error) {
                console.error("Failed to initialize skin viewer", error);
                onSkinLoadStateChange?.(false);
            }
        };

        void initViewer();

        return () => {
            cancelled = true;
            resizeObserver?.disconnect();
            const viewer = viewerRef.current;
            viewerRef.current = null;
            viewer?.dispose?.();
        };
    }, [backgroundColor, onSkinLoadStateChange]);

    // 3D room around the player; rebuilt when the theme changes.
    const roomDark = room?.dark;
    const roomAccent = room?.accent;
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer || !viewerReady || roomDark === undefined || !roomAccent) return;
        const disposeRoom = addPreviewRoom(viewer.scene, { dark: roomDark, accent: roomAccent });
        const controls = viewer.controls;
        const prev = { max: controls.maxDistance, min: controls.minDistance, polar: controls.maxPolarAngle };
        controls.maxDistance = PREVIEW_ROOM_LIMITS.maxDistance;
        controls.minDistance = PREVIEW_ROOM_LIMITS.minDistance;
        controls.maxPolarAngle = PREVIEW_ROOM_LIMITS.maxPolarAngle;
        return () => {
            disposeRoom();
            controls.maxDistance = prev.max;
            controls.minDistance = prev.min;
            controls.maxPolarAngle = prev.polar;
        };
    }, [viewerReady, roomDark, roomAccent]);

    
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer || !viewerReady) return;

        let cancelled = false;

        const syncAnim = async () => {
            const modules = await loadSkinViewerModule();
            if (cancelled) return;

            viewer.animation = null;

            let animInstance: any = null;
            const custom = customAnimations[animationType];
            if (custom) {
                animInstance = new modules.FunctionAnimation((player: any, progress: number) => custom(player, progress));
            } else if (animationType === "walk") {
                animInstance = new modules.WalkingAnimation();
            } else if (animationType === "run") {
                animInstance = new modules.RunningAnimation();
            } else if (animationType === "fly") {
                animInstance = new modules.FlyingAnimation();
            } else if (animationType === "swim") {
                animInstance = new modules.SwimAnimation();
            } else if (animationType === "crouch") {
                animInstance = new modules.CrouchAnimation();
            } else if (animationType === "wave") {
                animInstance = new modules.WaveAnimation("right");
            } else if (animationType === "punch") {
                animInstance = new modules.HitAnimation();
            } else {
                animInstance = new modules.IdleAnimation();
            }

            viewer.animation = animInstance;
        };

        void syncAnim();

    }, [animationType, viewerReady]);

    
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer || !viewerReady) return;

        if (animationType === "fly") {
            viewer.loadCape(elytraAssetUrl, { backEquipment: "elytra" });
        } else {
            viewer.loadCape(null);
        }
    }, [animationType, viewerReady]);

    
    useEffect(() => {
        const viewer = viewerRef.current;
        if (!viewer || !viewerReady) return;

        const fallbackSkin = getFallbackSkinDataUrl();
        const source = skinUrl || fallbackSkin;

        if (!source) {
            viewer.loadSkin(null);
            onSkinLoadStateChange?.(false);
            return;
        }

        // The image is loaded here and applied only if still wanted: viewer.loadSkin(url) lets an
        // older request finish last and put the wrong arm width back.
        let stale = false;
        const model = variant === "slim" ? "slim" : "default";
        const apply = (image: HTMLImageElement) => {
            if (stale) return;
            viewer.loadSkin(image, { model });
            viewer.playerObject.visible = true;
            onSkinLoadStateChange?.(false);
        };
        const fail = (error: unknown) => {
            if (stale) return;
            console.error("Failed to load skin preview", error);
            viewer.playerObject.visible = true;
            onSkinLoadStateChange?.(false);
        };

        const cached = loadedSkins.get(source);
        if (cached) {
            apply(cached);
            return;
        }

        viewer.playerObject.visible = false;
        onSkinLoadStateChange?.(true);
        loadSkinImage(source)
            .then(apply)
            .catch((error) => {
                if (fallbackSkin && source !== fallbackSkin) return loadSkinImage(fallbackSkin).then(apply);
                throw error;
            })
            .catch(fail);
        return () => { stale = true; };
    }, [skinUrl, variant, viewerReady, onSkinLoadStateChange]);

    return (
        <div
            ref={containerRef}
            className="relative w-full h-full overflow-hidden touch-none select-none"
            style={{ width, height, backgroundColor }}
        >
            <canvas ref={canvasRef} className="block w-full h-full" style={{ backgroundColor: "transparent" }} />
        </div>
    );
};

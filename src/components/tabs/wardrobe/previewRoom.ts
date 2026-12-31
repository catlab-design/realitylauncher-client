import * as THREE from "three";

/**
 * An empty blueprint room around the skin preview: blue floor and walls on a block grid and a
 * stand mark drawn in white under the player.
 *
 * Units follow skinview3d: 1 unit = 1 skin pixel, a block is 16 units, the player's feet
 * are at y = -16 and the orbit camera stays within ~80 units of the origin.
 */

const B = 16;
const FLOOR = -16;
const HALF = 88;
const HEIGHT = 96;

export interface PreviewRoomOptions {
    /** Night mood: deeper blue. */
    dark: boolean;
    /** Theme accent (kept for API stability; a blueprint is white on blue). */
    accent: string;
}

type Vec = [number, number, number];

export function addPreviewRoom(scene: THREE.Scene, { dark }: PreviewRoomOptions): () => void {
    const group = new THREE.Group();
    group.name = "preview-room";
    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

    const paper = dark ? "#2b5c9e" : "#4a86c8";

    /** One block of blueprint paper: a strong line on the block edge, faint lines every quarter. */
    const gridTexture = (repeatX: number, repeatY: number) => {
        const size = 128;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = "rgba(255,255,255,0.13)";
        for (let i = 1; i < 4; i++) {
            ctx.fillRect((i * size) / 4, 0, 1, size);
            ctx.fillRect(0, (i * size) / 4, size, 1);
        }
        ctx.fillStyle = "rgba(255,255,255,0.38)";
        ctx.fillRect(0, 0, 2, size);
        ctx.fillRect(0, 0, size, 2);
        const texture = track(new THREE.CanvasTexture(canvas));
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(repeatX, repeatY);
        texture.anisotropy = 8;
        return texture;
    };

    const sheet = (w: number, h: number, position: Vec, rotation: Vec) => {
        const mesh = new THREE.Mesh(
            track(new THREE.PlaneGeometry(w, h)),
            track(new THREE.MeshBasicMaterial({ map: gridTexture(w / B, h / B) })),
        );
        mesh.position.set(...position);
        mesh.rotation.set(...rotation);
        group.add(mesh);
    };
    const wallY = FLOOR + HEIGHT / 2;
    sheet(HALF * 2, HALF * 2, [0, FLOOR, 0], [-Math.PI / 2, 0, 0]);
    sheet(HALF * 2, HALF * 2, [0, FLOOR + HEIGHT, 0], [Math.PI / 2, 0, 0]);
    sheet(HALF * 2, HEIGHT, [0, wallY, -HALF], [0, 0, 0]);
    sheet(HALF * 2, HEIGHT, [0, wallY, HALF], [0, Math.PI, 0]);
    sheet(HALF * 2, HEIGHT, [-HALF, wallY, 0], [0, Math.PI / 2, 0]);
    sheet(HALF * 2, HEIGHT, [HALF, wallY, 0], [0, -Math.PI / 2, 0]);

    const ink = track(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92 }));
    /** Line segments in room coordinates: y counts up from the floor. */
    const lines = (...points: Vec[]) => {
        const geometry = track(new THREE.BufferGeometry().setFromPoints(points.map(([x, y, z]) => new THREE.Vector3(x, FLOOR + y, z))));
        group.add(new THREE.LineSegments(geometry, ink));
    };
    const rectOnFloor = (half: number) =>
        lines(
            [-half, 0.3, -half], [half, 0.3, -half], [half, 0.3, -half], [half, 0.3, half],
            [half, 0.3, half], [-half, 0.3, half], [-half, 0.3, half], [-half, 0.3, -half],
        );

    // Stand mark under the player with its centre cross.
    rectOnFloor(B);
    rectOnFloor(B - 3);
    lines([-B - 6, 0.3, 0], [B + 6, 0.3, 0], [0, 0.3, -B - 6], [0, 0.3, B + 6]);

    scene.add(group);
    return () => {
        scene.remove(group);
        for (const d of disposables) d.dispose();
    };
}

/** Keeps the orbit camera inside the room and above the floor. */
export const PREVIEW_ROOM_LIMITS = {
    maxDistance: HALF - 8,
    minDistance: 10,
    maxPolarAngle: Math.PI * 0.55,
};

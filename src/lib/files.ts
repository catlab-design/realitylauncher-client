export function baseName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
}

export function hasExtension(path: string, extensions: string[]): boolean {
    const name = baseName(path).toLowerCase();
    return extensions.some((extension) => name.endsWith(extension));
}

/** The first names, then how many were left out. */
export function shortList(names: string[], max = 3): string {
    const shown = names.slice(0, max).join(", ");
    return names.length > max ? `${shown} +${names.length - max}` : shown;
}

export function formatBytes(bytes: number): string {
    if (bytes < 1) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1);
    return `${parseFloat((bytes / 1024 ** i).toFixed(1))} ${units[i]}`;
}

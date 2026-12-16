// Every Reality service runs on two domains with the same subdomains:
// notpumpkins.dev (primary) and catlabdesign.space (backup). The Rust side
// probes the primary at startup and every few minutes; when it is down it
// switches to the backup and emits `api-base-changed`.
export const PRIMARY_API_BASE_URL = "https://api.reality.notpumpkins.dev";
export const BACKUP_API_BASE_URL = "https://api.reality.catlabdesign.space";

/** @deprecated The base can change at runtime; use getApiBase() or apiUrl(). */
export const API_BASE_URL = PRIMARY_API_BASE_URL;

let currentBase = PRIMARY_API_BASE_URL;

export function getApiBase(): string {
  return currentBase;
}

export function setApiBase(base: string): void {
  if (base === PRIMARY_API_BASE_URL || base === BACKUP_API_BASE_URL) {
    currentBase = base;
  }
}

export function apiUrl(path: string, params?: Record<string, string>): string {
  const url = new URL(path, currentBase);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value) url.searchParams.append(key, value);
  }
  return url.toString();
}

/** Follows the Rust side's domain choice. Safe to call outside Tauri. */
export async function initApiBase(): Promise<void> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const { listen } = await import("@tauri-apps/api/event");
    await listen<string>("api-base-changed", (event) => setApiBase(event.payload));
    setApiBase(await invoke<string>("get_api_base"));
  } catch {
    // Not running under Tauri (tests, plain browser): keep the primary.
  }
}

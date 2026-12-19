const DEFAULT_RAM_MB = 4096;

/**
 * Recommended game memory for a machine reporting `systemRamMB`, capped at `capMB`.
 * Thresholds sit below the nominal sizes because firmware and integrated graphics
 * reserve part of the RAM (an "8 GB" PC reports about 7,700 MB).
 */
export function recommendedRamFor(systemRamMB: number, capMB: number): number {
    let advice: number;
    if (systemRamMB <= 0) advice = DEFAULT_RAM_MB;
    else if (systemRamMB >= 30000) advice = 16384;
    else if (systemRamMB >= 15000) advice = 8192;
    else if (systemRamMB >= 11000) advice = 6144;
    else if (systemRamMB >= 7000) advice = 4096;
    else advice = Math.min(4096, Math.max(2048, systemRamMB - 2048));
    return capMB > 0 ? Math.min(advice, capMB) : advice;
}

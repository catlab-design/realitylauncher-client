/** No JVM flags by default: newer Java versions reject some of the old tuned flags. */
export const DEFAULT_JAVA_ARGUMENTS = "";

/** The launcher default before 5.4.2, cleared on load so existing installs stop passing it. */
const LEGACY_DEFAULT_JAVA_ARGUMENTS =
    "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+DisableExplicitGC";

/** Migrates an unset or untouched legacy default to no flags; keeps custom arguments. */
export function migrateJavaArguments(value: string | undefined | null): string {
    return !value || value === LEGACY_DEFAULT_JAVA_ARGUMENTS ? "" : value;
}

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import toast from "react-hot-toast";
import { Icons } from "../../ui/Icons";
import { Portal } from "../../ui/Portal";
import { FileSelectionTree } from "./FileSelectionTree";
import { useTranslation } from "../../../hooks/useTranslation";
import { useMotionPreset } from "../../../lib/motion";
import { playClick } from "../../../lib/sounds";
import { errorText } from "../../../lib/boost";
import { baseName, formatBytes } from "../../../lib/files";
import { exportErrorText, initialPaths, selectionSize } from "../../../lib/export";
import type { ExportFormat, ExportNode, GameInstance } from "../../../types/launcher";

interface ExportInstanceModalProps {
    instance: GameInstance;
    colors: any;
    language: "th" | "en";
    onClose: () => void;
}

const FORMATS = [
    { id: "rlpack", title: "export_rlpack", desc: "export_rlpack_desc" },
    { id: "mrpack", title: "export_mrpack", desc: "export_mrpack_desc" },
    { id: "zip", title: "export_backup", desc: "export_backup_desc" },
] as const;

export function ExportInstanceModal({ instance, colors, language, onClose }: ExportInstanceModalProps) {
    const { t } = useTranslation(language);
    const m = useMotionPreset();
    const [format, setFormat] = useState<ExportFormat>("rlpack");
    const [name, setName] = useState(instance.name);
    const [version, setVersion] = useState("1.0.0");
    const [nodes, setNodes] = useState<ExportNode[] | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [exporting, setExporting] = useState(false);
    const [percent, setPercent] = useState<number | null>(null);

    useEffect(() => {
        let alive = true;
        window.api?.instanceExportFiles(instance.id)
            .then((files) => {
                if (!alive) return;
                setNodes(files);
                setSelected(new Set(initialPaths(files)));
            })
            .catch((error) => {
                if (!alive) return;
                setNodes([]);
                toast.error(`${t("error_loading_files")}: ${errorText(error)}`);
            });
        return () => { alive = false; };
    }, [instance.id]);

    const runExport = async () => {
        const finalName = name.trim() || instance.name;
        const offProgress = window.api?.onExportProgress((d) => {
            if (d.instanceId === instance.id) setPercent(Math.floor((d.done / Math.max(d.total, 1)) * 100));
        });
        setExporting(true);
        try {
            const destination = await window.api!.browseExportPath(finalName, format);
            if (!destination) return;
            const result = await window.api!.instanceExport({
                instanceId: instance.id,
                format,
                paths: [...selected],
                destination,
                name: finalName,
                version: version.trim() || "1.0.0",
            });
            toast.success(t("export_done", { file: baseName(destination), size: formatBytes(result.size) }), { duration: 6000 });
            if (result.offline) toast(t("export_offline"), { duration: 8000 });
            onClose();
        } catch (error) {
            const known = exportErrorText(error);
            if (known === "export_cancelled") toast(t(known));
            else toast.error(known ? t(known) : `${t("export_failed")}${errorText(error)}`, { duration: 8000 });
        } finally {
            offProgress?.();
            setExporting(false);
            setPercent(null);
        }
    };

    const field = "w-full rounded-xl px-4 py-2.5 text-sm outline-none disabled:opacity-60";
    const fieldStyle = { backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface };
    const label = "mb-1.5 block text-sm font-medium";

    return (
        <Portal>
            <motion.div
                className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-3 backdrop-blur-md sm:p-5"
                onClick={() => { if (!exporting) onClose(); }}
                variants={m.modal.backdrop}
                {...m.states}
            >
                <motion.div
                    role="dialog"
                    aria-modal="true"
                    aria-label={t("export_instance_title")}
                    className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10"
                    style={{ backgroundColor: colors.surface }}
                    onClick={(e) => e.stopPropagation()}
                    variants={m.modal.panel}
                >
                    <div className="flex items-center justify-between px-6 py-4">
                        <h3 className="truncate text-lg font-semibold" style={{ color: colors.onSurface }}>{t("export_instance_title")}</h3>
                        <button type="button" onClick={onClose} disabled={exporting} aria-label={t("close")} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40" style={{ color: colors.onSurface }}>
                            <Icons.Close className="h-5 w-5" />
                        </button>
                    </div>

                    <div className="flex-1 space-y-4 overflow-y-auto px-6 pb-2 custom-scrollbar">
                        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label={t("choose_format")}>
                            {FORMATS.map((f) => (
                                <button
                                    key={f.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={format === f.id}
                                    disabled={exporting}
                                    onClick={() => { playClick(); setFormat(f.id); }}
                                    className="rounded-xl border-2 p-3 text-left transition-colors first:col-span-2 disabled:opacity-60"
                                    style={{ borderColor: format === f.id ? colors.secondary : "transparent", backgroundColor: colors.surfaceContainerHighest }}
                                >
                                    <span className="block text-sm font-medium" style={{ color: colors.onSurface }}>{t(f.title)}</span>
                                    <span className="mt-1 block text-xs" style={{ color: colors.onSurfaceVariant }}>{t(f.desc)}</span>
                                </button>
                            ))}
                        </div>

                        <div className="flex gap-3">
                            <label className="min-w-0 flex-1">
                                <span className={label} style={{ color: colors.onSurface }}>{t("export_name")}</span>
                                <input value={name} onChange={(e) => setName(e.target.value)} disabled={exporting} className={field} style={fieldStyle} />
                            </label>
                            {format !== "zip" && (
                                <label className="w-28">
                                    <span className={label} style={{ color: colors.onSurface }}>{t("export_version")}</span>
                                    <input value={version} onChange={(e) => setVersion(e.target.value)} disabled={exporting} className={field} style={fieldStyle} />
                                </label>
                            )}
                        </div>

                        <div>
                            <span className={label} style={{ color: colors.onSurface }}>{t("export_included_files")}</span>
                            {nodes ? (
                                <FileSelectionTree nodes={nodes} selected={selected} onChange={setSelected} disabled={exporting} colors={colors} />
                            ) : (
                                <div className="flex justify-center py-8"><Icons.Spinner className="h-5 w-5 animate-spin" style={{ color: colors.secondary }} /></div>
                            )}
                            <p className="mt-2 text-xs" style={{ color: colors.onSurfaceVariant }}>{t("export_private_note")}</p>
                        </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 px-6 py-4">
                        <span className="text-sm" aria-live="polite" style={{ color: colors.onSurfaceVariant }}>
                            {exporting
                                ? percent === null ? t("preparing_export_dot") : `${t("exporting")} ${percent}%`
                                : formatBytes(selectionSize(nodes ?? [], selected))}
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => { playClick(); if (exporting) void window.api?.instanceExportCancel(); else onClose(); }}
                                className="rounded-xl px-4 py-2 text-sm"
                                style={fieldStyle}
                            >
                                {t("cancel")}
                            </button>
                            <button
                                type="button"
                                onClick={() => { playClick(); void runExport(); }}
                                disabled={exporting || selected.size === 0}
                                className="flex items-center gap-2 rounded-xl px-5 py-2 text-sm font-medium transition-all hover:brightness-105 disabled:opacity-50"
                                style={{ backgroundColor: colors.secondary, color: "#1a1a1a" }}
                            >
                                {exporting && <Icons.Spinner className="h-4 w-4 animate-spin" />}
                                {t("export_btn")}
                            </button>
                        </div>
                    </div>
                </motion.div>
            </motion.div>
        </Portal>
    );
}

import { useState } from "react";
import { Icons } from "../../ui/Icons";
import { formatBytes } from "../../../lib/files";
import { leafPaths, selectionState } from "../../../lib/export";
import type { ExportNode } from "../../../types/launcher";

interface FileSelectionTreeProps {
    nodes: ExportNode[];
    selected: ReadonlySet<string>;
    onChange: (selected: Set<string>) => void;
    disabled?: boolean;
    colors: any;
}

export function FileSelectionTree({ nodes, selected, onChange, disabled, colors }: FileSelectionTreeProps) {
    const toggle = (node: ExportNode) => {
        const next = new Set(selected);
        const add = selectionState(node, selected) === "off";
        for (const path of leafPaths(node)) {
            if (add) next.add(path);
            else next.delete(path);
        }
        onChange(next);
    };

    return (
        <div className="max-h-64 overflow-y-auto rounded-xl border p-2 custom-scrollbar" style={{ borderColor: colors.outline + "30", backgroundColor: colors.surfaceContainer }}>
            {nodes.map((node) => (
                <TreeNode key={node.path} node={node} selected={selected} onToggle={toggle} disabled={disabled} colors={colors} level={0} />
            ))}
        </div>
    );
}

interface TreeNodeProps {
    node: ExportNode;
    selected: ReadonlySet<string>;
    onToggle: (node: ExportNode) => void;
    disabled?: boolean;
    colors: any;
    level: number;
}

function TreeNode({ node, selected, onToggle, disabled, colors, level }: TreeNodeProps) {
    const [expanded, setExpanded] = useState(false);
    const state = selectionState(node, selected);
    const hasChildren = !!node.children?.length;

    return (
        <div>
            <div className="flex items-center gap-2 rounded px-2 py-1 hover:bg-white/5" style={{ paddingLeft: level * 16 + 8 }}>
                <button
                    type="button"
                    onClick={() => setExpanded(!expanded)}
                    aria-expanded={expanded}
                    aria-label={node.name}
                    className={`flex h-4 w-4 items-center justify-center transition-transform ${expanded ? "rotate-90" : ""} ${hasChildren ? "" : "invisible"}`}
                    style={{ color: colors.onSurfaceVariant }}
                >
                    <i className="fa-solid fa-chevron-right text-[10px]" />
                </button>
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={state === "mixed" ? "mixed" : state === "on"}
                    disabled={disabled}
                    onClick={() => onToggle(node)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-60"
                >
                    <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
                        style={{
                            borderColor: state === "off" ? colors.outline : colors.secondary,
                            backgroundColor: state === "off" ? "transparent" : colors.secondary,
                            color: "#1a1a1a",
                        }}
                    >
                        {state === "on" && <i className="fa-solid fa-check text-[10px]" />}
                        {state === "mixed" && <span className="h-0.5 w-2 rounded-full bg-current" />}
                    </span>
                    <span className="flex w-5 shrink-0 justify-center opacity-70" style={{ color: colors.secondary }}>
                        {node.type === "directory" ? <Icons.Folder className="h-4 w-4" /> : <i className="fa-regular fa-file text-xs" />}
                    </span>
                    <span className="flex-1 truncate text-sm" style={{ color: colors.onSurface }}>{node.name}</span>
                    <span className="text-xs opacity-60" style={{ color: colors.onSurfaceVariant }}>{formatBytes(node.size)}</span>
                </button>
            </div>
            {expanded && node.children?.map((child) => (
                <TreeNode key={child.path} node={child} selected={selected} onToggle={onToggle} disabled={disabled} colors={colors} level={level + 1} />
            ))}
        </div>
    );
}

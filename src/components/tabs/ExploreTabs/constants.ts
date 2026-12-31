import type { ProjectType } from "./types";
import { createElement } from "react";
import { MaterialSymbol, type SymbolName } from "../../ui/MaterialSymbol";

const tabIcon = (name: SymbolName) => (props: { className?: string }) => createElement(MaterialSymbol, { name, ...props });

export const SEARCH_DEBOUNCE_MS = 300;

export const PROJECT_TABS: {
  id: ProjectType;
  labelKey: string;
  icon: React.ComponentType<any>;
}[] = [
  { id: "modpack", labelKey: "modpacks", icon: tabIcon("package_2") },
  { id: "mod", labelKey: "mods", icon: tabIcon("deployed_code") },
  { id: "resourcepack", labelKey: "resourcepacks", icon: tabIcon("palette") },
  { id: "datapack", labelKey: "datapacks", icon: tabIcon("database") },
  { id: "shader", labelKey: "shaders", icon: tabIcon("light_mode") },
];



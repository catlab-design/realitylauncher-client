import type { SymbolName } from "../../ui/MaterialSymbol";




import fabricIcon from "../../../assets/fabric.svg";
import forgeIcon from "../../../assets/forge.svg";
import neoforgeIcon from "../../../assets/neoforge.svg";
import quiltIcon from "../../../assets/quilt.svg";

export interface CategoryOption {
    id: string;
    icon: SymbolName;
}

export interface LoaderOption {
    id: string;
    svg: string;
    color: string;
}

export interface EnvironmentOption {
    id: string;
    icon: SymbolName;
}

export interface SortOption {
    value: string;
    labelKey: string;
}

export const CATEGORIES: CategoryOption[] = [
    { id: "adventure", icon: "explore" },
    { id: "cursed", icon: "skull" },
    { id: "decoration", icon: "chair" },
    { id: "economy", icon: "attach_money" },
    { id: "equipment", icon: "shield" },
    { id: "food", icon: "restaurant" },
    { id: "game-mechanics", icon: "settings" },
    { id: "library", icon: "menu_book" },
    { id: "magic", icon: "wand_stars" },
    { id: "management", icon: "dns" },
    { id: "minigame", icon: "sports_esports" },
    { id: "mobs", icon: "pets" },
    { id: "optimization", icon: "bolt" },
    { id: "social", icon: "forum" },
    { id: "storage", icon: "inventory_2" },
    { id: "technology", icon: "memory" },
    { id: "transportation", icon: "local_shipping" },
    { id: "utility", icon: "construction" },
    { id: "worldgen", icon: "public" },
];



export const LOADERS: LoaderOption[] = [
    { id: "fabric", svg: fabricIcon, color: "#dbb168" },
    { id: "forge", svg: forgeIcon, color: "#5a7fa0" },
    { id: "neoforge", svg: neoforgeIcon, color: "#e07030" },
    { id: "quilt", svg: quiltIcon, color: "#9966cc" },
];

export const ENVIRONMENTS: EnvironmentOption[] = [
    { id: "client", icon: "desktop_windows" },
    { id: "server", icon: "dns" },
];

export const MC_VERSIONS: string[] = [
    "1.21.5", "1.21.4", "1.21.3", "1.21.2", "1.21.1", "1.21",
    "1.20.6", "1.20.4", "1.20.2", "1.20.1", "1.20",
    "1.19.4", "1.19.2", "1.19.1", "1.19",
    "1.18.2", "1.18.1", "1.18",
    "1.17.1", "1.17",
    "1.16.5", "1.16.4", "1.16.3", "1.16.2", "1.16.1", "1.16",
    "1.15.2", "1.15.1", "1.15",
    "1.14.4", "1.14.3", "1.14.2", "1.14.1", "1.14",
    "1.13.2", "1.13.1", "1.13",
    "1.12.2", "1.12.1", "1.12",
    "1.11.2", "1.11",
    "1.10.2", "1.10",
    "1.9.4", "1.9",
    "1.8.9", "1.8",
    "1.7.10", "1.7.2",
];

export const SORT_OPTIONS: SortOption[] = [
    { value: "relevance", labelKey: "sort.relevance" },
    { value: "downloads", labelKey: "sort.downloads" },
    { value: "follows", labelKey: "sort.follows" },
    { value: "newest", labelKey: "sort.newest" },
    { value: "updated", labelKey: "sort.updated" },
];

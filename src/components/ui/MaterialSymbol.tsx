// Google Material Symbols (https://fonts.google.com/icons), painted with the text colour.
import search from "@material-symbols/svg-400/outlined/search.svg";
import filterAlt from "@material-symbols/svg-400/outlined/filter_alt.svg";
import keyboardArrowDown from "@material-symbols/svg-400/outlined/keyboard_arrow_down.svg";
import chevronLeft from "@material-symbols/svg-400/outlined/chevron_left.svg";
import chevronRight from "@material-symbols/svg-400/outlined/chevron_right.svg";
import check from "@material-symbols/svg-400/outlined/check.svg";
import gridView from "@material-symbols/svg-400/outlined/grid_view.svg";
import viewList from "@material-symbols/svg-400/outlined/view_list.svg";
import deployedCode from "@material-symbols/svg-400/outlined/deployed_code.svg";
import package2 from "@material-symbols/svg-400/outlined/package_2.svg";
import palette from "@material-symbols/svg-400/outlined/palette.svg";
import database from "@material-symbols/svg-400/outlined/database.svg";
import lightMode from "@material-symbols/svg-400/outlined/light_mode.svg";
import explore from "@material-symbols/svg-400/outlined/explore.svg";
import skull from "@material-symbols/svg-400/outlined/skull.svg";
import chair from "@material-symbols/svg-400/outlined/chair.svg";
import attachMoney from "@material-symbols/svg-400/outlined/attach_money.svg";
import shield from "@material-symbols/svg-400/outlined/shield.svg";
import restaurant from "@material-symbols/svg-400/outlined/restaurant.svg";
import settings from "@material-symbols/svg-400/outlined/settings.svg";
import menuBook from "@material-symbols/svg-400/outlined/menu_book.svg";
import wandStars from "@material-symbols/svg-400/outlined/wand_stars.svg";
import dns from "@material-symbols/svg-400/outlined/dns.svg";
import sportsEsports from "@material-symbols/svg-400/outlined/sports_esports.svg";
import pets from "@material-symbols/svg-400/outlined/pets.svg";
import bolt from "@material-symbols/svg-400/outlined/bolt.svg";
import forum from "@material-symbols/svg-400/outlined/forum.svg";
import inventory2 from "@material-symbols/svg-400/outlined/inventory_2.svg";
import memory from "@material-symbols/svg-400/outlined/memory.svg";
import localShipping from "@material-symbols/svg-400/outlined/local_shipping.svg";
import construction from "@material-symbols/svg-400/outlined/construction.svg";
import publicIcon from "@material-symbols/svg-400/outlined/public.svg";
import desktopWindows from "@material-symbols/svg-400/outlined/desktop_windows.svg";

const SYMBOLS = {
    search: search,
    filter_alt: filterAlt,
    keyboard_arrow_down: keyboardArrowDown,
    chevron_left: chevronLeft,
    chevron_right: chevronRight,
    check: check,
    grid_view: gridView,
    view_list: viewList,
    deployed_code: deployedCode,
    package_2: package2,
    palette: palette,
    database: database,
    light_mode: lightMode,
    explore: explore,
    skull: skull,
    chair: chair,
    attach_money: attachMoney,
    shield: shield,
    restaurant: restaurant,
    settings: settings,
    menu_book: menuBook,
    wand_stars: wandStars,
    dns: dns,
    sports_esports: sportsEsports,
    pets: pets,
    bolt: bolt,
    forum: forum,
    inventory_2: inventory2,
    memory: memory,
    local_shipping: localShipping,
    construction: construction,
    public: publicIcon,
    desktop_windows: desktopWindows,
};

export type SymbolName = keyof typeof SYMBOLS;

export function MaterialSymbol({ name, className = "w-5 h-5", style }: { name: SymbolName; className?: string; style?: React.CSSProperties }) {
    const mask = `url("${SYMBOLS[name]}") center / contain no-repeat`;
    return <span aria-hidden="true" className={`inline-block shrink-0 ${className}`} style={{ backgroundColor: "currentColor", mask, WebkitMask: mask, ...style }} />;
}

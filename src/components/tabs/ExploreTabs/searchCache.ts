import { normalizeCurseforgeSearchHit, normalizeModrinthSearchHit } from "./normalizers";
import { CONTENT_SOURCES } from "./types";
import type { ModrinthProject } from "./types";

/** A cached page shows instantly; it is refetched in the background once older than this. */
export const SEARCH_FRESH_MS = 2 * 60 * 1000;
/** Older than this, a cached page is ignored and loaded normally. */
const SEARCH_MAX_AGE_MS = 30 * 60 * 1000;
const SEARCH_CACHE_LIMIT = 60;

const CURSEFORGE_LOADERS: Record<string, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };

export interface SearchParams {
    query: string;
    page: number;
    projectType: string;
    sortBy: string;
    viewCount: number;
    contentSource: string;
    mcVersionFilters: string[];
    loaderFilters: string[];
    categoryFilters: string[];
    environmentFilters: string[];
}

export interface SearchPage {
    results: ModrinthProject[];
    totalHits: number;
    at: number;
}

// Search pages are kept for the app session, so going back to one is instant.
const pages = new Map<string, SearchPage>();
const inFlight = new Map<string, Promise<SearchPage | null>>();

export const searchKey = (params: SearchParams) => JSON.stringify(params);

export function cachedSearch(params: SearchParams): SearchPage | undefined {
    const page = pages.get(searchKey(params));
    return page && Date.now() - page.at < SEARCH_MAX_AGE_MS ? page : undefined;
}

function remember(key: string, page: SearchPage) {
    pages.delete(key);
    pages.set(key, page);
    while (pages.size > SEARCH_CACHE_LIMIT) {
        const oldest = pages.keys().next().value;
        if (oldest === undefined) break;
        pages.delete(oldest);
    }
}

async function requestSearch(params: SearchParams, unknown: string): Promise<SearchPage | null> {
    const { query, page, projectType, sortBy, viewCount, contentSource, mcVersionFilters, loaderFilters, categoryFilters, environmentFilters } = params;
    if (contentSource === CONTENT_SOURCES.MODRINTH) {
        const facets: string[][] = [];
        if (categoryFilters.length) facets.push(categoryFilters.map((c) => `categories:${c}`));
        if (loaderFilters.length) facets.push(loaderFilters.map((l) => `categories:${l}`));
        if (mcVersionFilters.length) facets.push(mcVersionFilters.map((v) => `versions:${v}`));
        if (environmentFilters.includes("client")) facets.push(["client_side:required", "client_side:optional"]);
        if (environmentFilters.includes("server")) facets.push(["server_side:required", "server_side:optional"]);

        const result = await window.api?.modrinthSearch?.({
            query,
            projectType,
            sortBy,
            limit: viewCount,
            offset: (page - 1) * viewCount,
            // gameVersion/loader on the helper are AND-only single values; the full OR list goes through `facets`.
            facets: facets.length > 0 ? JSON.stringify(facets) : undefined,
        });
        if (!result?.hits) return null;
        return {
            results: result.hits.map((hit: any) => normalizeModrinthSearchHit(hit, unknown)),
            totalHits: result.total_hits ?? result.totalHits ?? 0,
            at: Date.now(),
        };
    }

    // CurseForge search takes one game version and one loader, so the first of each selection is used.
    const loader = loaderFilters[0];
    const result = await window.api?.curseforgeSearch?.({
        query,
        projectType,
        sortBy,
        pageSize: viewCount,
        index: (page - 1) * viewCount,
        gameVersion: mcVersionFilters[0] || undefined,
        modLoaderType: loader ? CURSEFORGE_LOADERS[loader.toLowerCase()] : undefined,
    });
    if (!result?.data) return null;
    return {
        results: result.data.map((hit: any) => normalizeCurseforgeSearchHit(hit, unknown)),
        totalHits: result.pagination?.totalCount || 0,
        at: Date.now(),
    };
}

/** Loads a page and caches it. A page that is already on its way is not asked for twice. */
export function fetchSearch(params: SearchParams, unknown: string): Promise<SearchPage | null> {
    const key = searchKey(params);
    const running = inFlight.get(key);
    if (running) return running;
    const request = requestSearch(params, unknown)
        .then((page) => {
            if (page) remember(key, page);
            return page;
        })
        .finally(() => inFlight.delete(key));
    inFlight.set(key, request);
    return request;
}

/** Loads pages the player is likely to open next, one after another, with their icons. */
export async function prefetchSearches(list: SearchParams[], unknown: string, stopped: () => boolean) {
    for (const params of list) {
        if (stopped()) return;
        if (cachedSearch(params)) continue;
        const page = await fetchSearch(params, unknown).catch(() => null);
        for (const project of page?.results ?? []) {
            if (project.icon_url) new Image().src = project.icon_url;
        }
    }
}

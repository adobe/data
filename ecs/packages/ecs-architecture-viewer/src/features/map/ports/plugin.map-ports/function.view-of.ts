// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { View } from "./type.view.js";

/**
 * The view a page's query names, `search` as `location.search` gives it: `focus`, the path of the folder shown alone;
 * `open`, the paths of the features expanded; `closed`, the layers closed; and `fold`, the paths of the folds toggled,
 * a module's path and `/*` for the modules inside it. Each list is comma-separated, each value URI-encoded. A folder's
 * path is its id without `folder:`; what's missing is empty.
 */
export const viewOf = (search: string): View => {
    const values = new Map<string, string[]>();
    for (const pair of search.replace(/^\?/, "").split("&")) {
        const at = pair.indexOf("=");
        if (at === -1) continue;
        const name = pair.slice(0, at), value = pair.slice(at + 1);
        if (!names.has(name)) continue;
        values.set(name, value.split(",").flatMap(each => {
            const decoded = decode(each);
            return decoded === null || decoded === "" ? [] : [decoded];
        }));
    }
    const folders = (name: string): string[] => (values.get(name) ?? []).map(path => `folder:${path}`);
    return { focus: folders("focus")[0] ?? null, expanded: folders("open"), closed: values.get("closed") ?? [], toggled: folders("fold") };
};

/** The names of the query's parameters a view is read from and written to. */
const names = new Set(["focus", "open", "closed", "fold"]);

/** A value decoded, or null where it isn't encoded right. */
const decode = (value: string): string | null => {
    try {
        return decodeURIComponent(value.replaceAll("+", " "));
    }
    catch {
        return null;
    }
};

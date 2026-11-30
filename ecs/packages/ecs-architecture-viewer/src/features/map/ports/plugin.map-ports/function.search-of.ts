// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { View } from "./type.view.js";

/**
 * A page's query, `?…`, or "" for none, showing `view` as `viewOf` reads it: `search`'s other parameters, such as `map`,
 * as they are, then `focus`, `open`, `closed` and `fold` where they name anything, their lists sorted. Paths keep their
 * slashes, and commas in them are encoded.
 */
export const searchOf = (view: View, search: string): string => {
    const kept = search.replace(/^\?/, "").split("&").filter(pair => pair !== "" && !names.has(pair.split("=")[0] ?? ""));
    const list = (values: readonly string[]): string => [...values].sort().map(value => encodeURIComponent(value).replaceAll("%2F", "/")).join(",");
    const paths = (ids: readonly string[]): string[] => ids.filter(id => id.startsWith("folder:")).map(id => id.slice("folder:".length));
    const named: [string, string][] = [
        ["focus", list(paths(view.focus === null ? [] : [view.focus]))], ["open", list(paths(view.expanded))],
        ["closed", list(view.closed)], ["fold", list(paths(view.toggled))],
    ];
    const pairs = [...kept, ...named.filter(([, value]) => value !== "").map(([name, value]) => `${name}=${value}`)];
    return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
};

/** The names of the query's parameters a view is written to. */
const names = new Set(["focus", "open", "closed", "fold"]);

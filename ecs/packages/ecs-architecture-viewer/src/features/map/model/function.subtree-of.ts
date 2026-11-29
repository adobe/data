// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** The ids of a folder and every node under it. */
export const subtreeOf = (nodes: readonly MapNode[], folder: string): ReadonlySet<string> => {
    const held = new Map<string, string[]>();
    for (const each of nodes) if (each.parent !== undefined) held.set(each.parent, [...held.get(each.parent) ?? [], each.id]);
    const found = new Set<string>();
    const visit = (id: string): void => {
        found.add(id);
        for (const child of held.get(id) ?? []) visit(child);
    };
    visit(folder);
    return found;
};

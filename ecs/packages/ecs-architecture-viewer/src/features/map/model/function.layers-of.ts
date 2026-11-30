// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** The names of a document's layers, model, ports, elements and view first in that order, then any others by name. */
export const layersOf = (nodes: readonly MapNode[]): readonly string[] => {
    const names = new Set<string>();
    for (const each of nodes) if (each.kind === "folder" && each.layer === true) names.add(each.name);
    const rank = (name: string): number => {
        const at = standard.indexOf(name);
        return at === -1 ? standard.length : at;
    };
    return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
};

const standard = ["model", "ports", "elements", "view"];

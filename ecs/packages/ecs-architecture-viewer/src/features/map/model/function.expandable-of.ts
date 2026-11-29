// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";
import { isFeature } from "./function.is-feature.js";

/** The features whose sub-features can be expanded: every feature but the root holding a `features` folder of features. */
export const expandableOf = (nodes: readonly MapNode[], root: string): ReadonlySet<string> => {
    const byId = new Map(nodes.map(each => [each.id, each]));
    const found = new Set<string>();
    for (const each of nodes) {
        if (!isFeature(byId, root, each.id) || each.id === root) continue;
        const holder = byId.get(byId.get(each.id)?.parent ?? "")?.parent;
        if (holder !== undefined && holder !== root) found.add(holder);
    }
    return found;
};

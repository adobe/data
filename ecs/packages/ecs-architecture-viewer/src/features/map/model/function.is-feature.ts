// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** Whether a node is a feature: the root, or a folder in a `features` folder. */
export const isFeature = (byId: ReadonlyMap<string, MapNode>, root: string, id: string): boolean => {
    if (id === root) return true;
    const each = byId.get(id);
    return each?.kind === "folder" && each.parent !== undefined && byId.get(each.parent)?.name === "features" && byId.get(each.parent)?.kind === "folder";
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../model/index.js";
import { isFeature } from "../function.is-feature.js";

/**
 * Where each node shows, by id, when the map's top is `top`, the root or the folder shown alone. Folders open down to
 * the first features below the top; a feature shows its own layers, and its sub-features only while it's `expanded`.
 * A node hidden in a collapsed sub-feature shows as the same-named layer of the nearest feature shown, or that feature
 * where it has no such layer. Each node's `place` is itself or what it's hidden in, and its `box` the layer holding that
 * place: a shown node's, the layer holding it; a hidden one's, its place.
 */
export const shownPlacesOf = (nodes: readonly MapNode[], root: string, top: string, expanded: ReadonlySet<string>): ReadonlyMap<string, { readonly place: string; readonly box: string }> => {
    const byId = new Map(nodes.map(each => [each.id, each]));
    const above = new Set<string>();
    for (let at = byId.get(top)?.parent; at !== undefined; at = byId.get(at)?.parent) above.add(at);
    const featureAbove = (id: string): string | undefined => {
        for (let at = byId.get(id)?.parent; at !== undefined; at = byId.get(at)?.parent) if (isFeature(byId, root, at)) return at;
        return undefined;
    };
    const featureShown = new Map<string, boolean>();
    /** Whether a feature shows: the root, those above the top and the first below it, and sub-features of expanded ones shown. */
    const isShown = (feature: string): boolean => {
        const known = featureShown.get(feature);
        if (known !== undefined) return known;
        const holder = featureAbove(feature);
        const shown = holder === undefined || holder === root || above.has(holder) || (isShown(holder) && expanded.has(holder));
        featureShown.set(feature, shown);
        return shown;
    };
    /** Whether a node is hidden: in a feature not shown, or the `features` folder of one whose sub-features aren't. */
    const isHidden = (id: string): boolean => {
        for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) {
            if (isFeature(byId, root, at) && !isShown(at)) return true;
            const holder = byId.get(at)?.parent;
            if (byId.get(at)?.name === "features" && holder !== undefined && isFeature(byId, root, holder) && holder !== root && !above.has(holder) && !expanded.has(holder)) return true;
        }
        return false;
    };
    const layerOf = (id: string): string => {
        let folder: string | undefined;
        for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) {
            const each = byId.get(at);
            if (each?.kind !== "folder") continue;
            if (each.layer === true) return at;
            folder ??= at;
        }
        return folder ?? root;
    };
    const inTop = (id: string): boolean => {
        for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) if (at === top) return true;
        return false;
    };
    const placeOfHidden = (id: string): string => {
        let layer: string | undefined;
        for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) {
            if (isFeature(byId, root, at) && isShown(at)) {
                const name = layer === undefined ? undefined : byId.get(layer)?.name;
                return nodes.find(each => each.parent === at && each.kind === "folder" && each.layer === true && each.name === name)?.id ?? at;
            }
            if (byId.get(at)?.layer === true) layer = at;
        }
        return root;
    };
    const placed = new Map<string, { readonly place: string; readonly box: string }>();
    for (const each of nodes) {
        if (!inTop(each.id) || !isHidden(each.id)) placed.set(each.id, { place: each.id, box: layerOf(each.id) });
        else {
            const place = placeOfHidden(each.id);
            placed.set(each.id, { place, box: place });
        }
    }
    return placed;
};

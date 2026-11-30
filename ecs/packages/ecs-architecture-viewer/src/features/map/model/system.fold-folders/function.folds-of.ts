// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../model/index.js";

/**
 * How each folder's fold shows, by its key: its id, and for a module holding folders, its id and `/*` for the modules
 * inside it. A fold is `foldable` only with something shown inside: a module's components, resources, systems,
 * elements or plugins, or folders not `hidden`. By default a group is open, a module open where it shows anything of
 * its own, the modules inside one folded, and every fold in a `closed` layer folded; a `toggled` fold is the opposite.
 */
export const foldsOf = (
    nodes: readonly MapNode[], hidden: ReadonlySet<string>, closed: ReadonlySet<string>, toggled: ReadonlySet<string>,
): ReadonlyMap<string, { readonly foldable: boolean; readonly open: boolean; readonly layer: string | null }> => {
    const byId = new Map(nodes.map(each => [each.id, each]));
    const held = new Map<string, MapNode[]>();
    for (const each of nodes) {
        if (each.parent === undefined) continue;
        const list = held.get(each.parent);
        if (list === undefined) held.set(each.parent, [each]);
        else list.push(each);
    }
    const layerOf = (id: string): string | null => {
        for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) {
            const each = byId.get(at);
            if (each?.kind === "folder" && each.layer === true) return each.name;
        }
        return null;
    };
    const found = new Map<string, { readonly foldable: boolean; readonly open: boolean; readonly layer: string | null }>();
    const set = (key: string, foldable: boolean, byDefault: boolean, layer: string | null): void => {
        const open = byDefault && (layer === null || !closed.has(layer));
        found.set(key, { foldable, open: foldable && open !== toggled.has(key), layer });
    };
    for (const each of nodes) {
        if (each.kind !== "folder" || each.parent === undefined) continue;
        const children = held.get(each.id) ?? [];
        const folders = children.some(child => child.kind === "folder" && !hidden.has(child.id));
        const layer = layerOf(each.id);
        if (each.module !== true) {
            set(each.id, folders, true, layer);
            continue;
        }
        const own = children.some(child => ownKinds.has(child.kind));
        set(each.id, own || folders, own, layer);
        if (folders) set(`${each.id}/*`, true, false, layer);
    }
    return found;
};

const ownKinds = new Set<MapNode["kind"]>(["component", "resource", "index", "archetype", "system", "element", "plugin"]);

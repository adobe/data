// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { allNodes, byNodeId, loaded, type MapNode, node, parent } from "../../../model/index.js";
import { expandableOf } from "./function.expandable-of.js";
import { layersOf } from "./function.layers-of.js";
import { closedLayers } from "./resource.closed-layers.js";
import { expanded } from "./resource.expanded.js";
import { focus } from "./resource.focus.js";
import { toggledFolds } from "./resource.toggled-folds.js";

/**
 * Shows a view of the document held, by ids: the folder shown alone, or null for the whole app, the features expanded,
 * the layers closed and the folds toggled, as `toggledFolds` names them. What the document doesn't hold, or can't be
 * so, is left out.
 */
export const showView: System<{ readonly focus: string | null; readonly expanded: readonly string[]; readonly closed: readonly string[]; readonly toggled: readonly string[] }> = System.create({
    lookup: { all: { index: allNodes }, byId: { index: byNodeId }, nodes: { query: Query.create({ with: [node] }), optional: [parent] } },
}, ({ lookup, resources }, input: { readonly focus: string | null; readonly expanded: readonly string[]; readonly closed: readonly string[]; readonly toggled: readonly string[] }) => {
    const held = resources[loaded];
    if (held === null) return;
    const listed = lookup.all();
    const nodes: MapNode[] = [];
    for (let index = 0; index < listed.length; index++) nodes.push(listed.at(index)[node]);
    const keys = new Set<string>();
    const modules = new Set(nodes.filter(each => each.kind === "folder" && each.module === true).map(each => each.id));
    for (const each of nodes) {
        if (each.kind !== "folder") continue;
        keys.add(each.id);
        if (each.parent !== undefined && modules.has(each.parent)) keys.add(`${each.parent}/*`);
    }
    const shown = input.focus === null ? null : lookup.byId(input.focus)?.entity ?? null;
    const found = shown === null ? null : lookup.nodes(shown);
    const next: Entity | null = found === null || found[node].kind !== "folder" || found[parent] === undefined ? null : shown;
    if (next !== resources[focus]) resources[focus] = next;
    const expandable = expandableOf(nodes, held.root);
    const layers = new Set(layersOf(nodes));
    const features = changed(resources[expanded], input.expanded.filter(id => expandable.has(id)));
    if (features !== null) resources[expanded] = features;
    const closed = changed(resources[closedLayers], input.closed.filter(name => layers.has(name)));
    if (closed !== null) resources[closedLayers] = closed;
    const toggled = changed(resources[toggledFolds], input.toggled.filter(key => keys.has(key)));
    if (toggled !== null) resources[toggledFolds] = toggled;
});

/** The set of `values`, or null where it's `current`'s, so an unchanged set isn't seen to change. */
const changed = (current: ReadonlySet<string>, values: readonly string[]): ReadonlySet<string> | null => {
    const next = new Set(values);
    return next.size === current.size && [...next].every(value => current.has(value)) ? null : next;
};

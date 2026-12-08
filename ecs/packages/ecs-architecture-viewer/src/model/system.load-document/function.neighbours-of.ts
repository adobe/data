// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../type.map-node.js";

/**
 * Each node's neighbours, by id: the nodes it refers to, those referring to it, and, where a listener gives a system's
 * input field an event's detail field, each of the two for the other. Only ids among `nodes` count.
 */
export const neighboursOf = (nodes: readonly MapNode[]): ReadonlyMap<string, readonly string[]> => {
    const ids = new Set(nodes.map(each => each.id));
    const found = new Map<string, Set<string>>();
    const join = (a: string, b: string): void => {
        if (a === b || !ids.has(a) || !ids.has(b)) return;
        found.set(a, (found.get(a) ?? new Set()).add(b));
        found.set(b, (found.get(b) ?? new Set()).add(a));
    };
    for (const each of nodes) {
        for (const target of referencesOf(each)) join(each.id, target);
        for (const call of each.calls ?? []) for (const { field, value } of call.fields) join(field, value);
    }
    return new Map([...found].map(([id, set]) => [id, [...set]]));
};

/** The ids a node refers to: what an index is keyed by and matches, an archetype's components, its operations and the systems spawning it, what a system uses, the indexes it looks up and its group's members, what an element extends, what a connect defines and connects, an elements constant's elements, and a listener's events and systems. */
const referencesOf = (each: MapNode): readonly string[] => [
    ...each.kind === "index" ? [...each.key ?? [], ...each.query?.with ?? [], ...each.query?.not ?? []] : [],
    ...each.members ?? [], ...each.operations ?? [], ...each.spawnedBy ?? [],
    ...(each.lookups ?? []).map(lookup => lookup.index),
    ...each.group ?? [], ...each.reads ?? [], ...each.writes ?? [], ...each.adds ?? [], ...each.removes ?? [], ...each.deletes ?? [],
    ...each.extends === undefined ? [] : [each.extends],
    ...each.defines ?? [], ...each.connects ?? [], ...each.tags ?? [],
    ...each.events ?? [], ...(each.calls ?? []).map(call => call.system),
];

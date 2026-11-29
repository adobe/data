// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/**
 * What a folder's links reach outside it, when it's shown alone: of the nodes links join, data, element properties
 * and events, systems and listeners, those outside `inside` that one inside refers to or that refer to one inside, by
 * id, in the order `nodes` lists them.
 */
export const outsideOf = (nodes: readonly MapNode[], inside: ReadonlySet<string>): readonly string[] => {
    const reached = new Set<string>();
    for (const each of nodes) {
        const linked = linksOf(each);
        if (inside.has(each.id)) for (const id of linked) if (!inside.has(id)) reached.add(id);
        if (!inside.has(each.id) && linked.some(id => inside.has(id))) reached.add(each.id);
    }
    return nodes.flatMap(each => reached.has(each.id) && linkable.has(each.kind) ? [each.id] : []);
};

const linkable: ReadonlySet<MapNode["kind"]> = new Set(["component", "resource", "property", "event", "system", "listener"]);

/** The ids a node's links join it to: what a system uses, and a listener's events and systems. */
const linksOf = (each: MapNode): readonly string[] => [
    ...each.reads ?? [], ...each.writes ?? [], ...each.adds ?? [], ...each.removes ?? [],
    ...each.events ?? [], ...(each.calls ?? []).map(call => call.system),
];

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { loaded, type MapNode, node, parent } from "../../../model/index.js";
import { isFeature } from "./function.is-feature.js";
import { expanded } from "./resource.expanded.js";

/** Expands a feature's sub-features, or collapses them again; the root, or what isn't a feature, changes nothing. */
export const toggleFeature: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [node] }), optional: [parent] } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const found = lookup.nodes(input.entity);
    const holder = found?.[parent] === undefined ? null : lookup.nodes(found[parent]);
    const root = resources[loaded]?.root;
    if (found === null || holder === null || root === undefined) return;
    const byId = new Map<string, MapNode>([[found[node].id, found[node]], [holder[node].id, holder[node]]]);
    if (found[node].id === root || !isFeature(byId, root, found[node].id)) return;
    const next = new Set(resources[expanded]);
    if (!next.delete(found[node].id)) next.add(found[node].id);
    resources[expanded] = next;
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, Query, System } from "@adobe/ecs";
import { node } from "../../../model/index.js";
import { pinned } from "./resource.pinned.js";

/** Shows a node's note in full, or, for the node already shown, `Entity.none` or what isn't a node, none. */
export const pin: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const next = input.entity === Entity.none || input.entity === resources[pinned] || lookup.nodes(input.entity) === null ? null : input.entity;
    if (next !== resources[pinned]) resources[pinned] = next;
});

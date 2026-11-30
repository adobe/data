// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, Query, System } from "@adobe/ecs";
import { node } from "../../../model/index.js";
import { peeked } from "./resource.peeked.js";

/** Shows a node's doc comment beside its name; `Entity.none`, or what isn't a node, shows none. */
export const peek: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const next = input.entity === Entity.none || lookup.nodes(input.entity) === null ? null : input.entity;
    if (next !== resources[peeked]) resources[peeked] = next;
});

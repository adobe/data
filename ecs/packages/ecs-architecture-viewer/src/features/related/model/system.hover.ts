// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, Query, System } from "@adobe/ecs";
import { neighbours } from "../../../model/index.js";
import { hovered } from "./resource.hovered.js";
import { related } from "./resource.related.js";

/** Hovers a node, relating it and its neighbours; `Entity.none`, or what isn't a node, hovers none. */
export const hover: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [neighbours] }) } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const found = input.entity === Entity.none ? null : lookup.nodes(input.entity);
    const next = found === null ? null : input.entity;
    if (next === resources[hovered]) return;
    resources[hovered] = next;
    resources[related] = found === null ? [] : [input.entity, ...found[neighbours]];
});

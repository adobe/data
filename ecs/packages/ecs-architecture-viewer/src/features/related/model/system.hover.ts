// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, Query, System } from "@adobe/ecs";
import { neighbours } from "../../../model/index.js";
import { hovered } from "./resource.hovered.js";

/** Hovers a node; `Entity.none`, or what isn't a node, hovers none. */
export const hover: System<{ readonly entity: Entity }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [neighbours] }) } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const next = input.entity === Entity.none || lookup.nodes(input.entity) === null ? null : input.entity;
    if (next !== resources[hovered]) resources[hovered] = next;
});

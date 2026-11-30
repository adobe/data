// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { neighbours } from "../../../model/index.js";
import { pinned } from "../../notes/model/index.js";
import { hovered } from "./resource.hovered.js";
import { related } from "./resource.related.js";

/** Keeps `related`, the pinned node and the hovered node and their neighbours, as either changes. */
export const relate: System = System.create({
    resources: { changed: [hovered, pinned] },
    lookup: { nodes: { query: Query.create({ with: [neighbours] }) } },
}, ({ lookup, resources }) => {
    const focused = [resources[pinned], resources[hovered]].flatMap(entity => {
        const found = entity === null ? null : lookup.nodes(entity);
        return entity === null || found === null ? [] : [entity, ...found[neighbours]];
    });
    resources[related] = [...new Set<Entity>(focused)];
});

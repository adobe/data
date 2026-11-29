// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { allNodes, loaded, type MapNode, node } from "../../../model/index.js";
import { shownPlacesOf } from "./system.place-nodes/function.shown-places-of.js";
import { expanded } from "./resource.expanded.js";
import { focus } from "./resource.focus.js";
import { shownPlaces } from "./resource.shown-places.js";

/** Keeps where each node shows, `shownPlaces`, as the document, the folder shown alone or the features expanded change. */
export const placeNodes: System = System.create({
    resources: { changed: [loaded, focus, expanded] },
    lookup: { all: { index: allNodes }, nodes: { query: Query.create({ with: [node] }) } },
}, ({ lookup, resources }) => {
    const held = resources[loaded];
    const listed = lookup.all();
    const nodes: MapNode[] = [];
    const entities = new Map<string, Entity>();
    for (let index = 0; index < listed.length; index++) {
        const row = listed.at(index);
        nodes.push(row[node]);
        entities.set(row[node].id, row.entity);
    }
    const shown = resources[focus];
    const top = shown === null ? held?.root : lookup.nodes(shown)?.[node].id;
    const placed = new Map<Entity, { readonly place: Entity; readonly box: Entity }>();
    if (held !== null && top !== undefined) {
        for (const [id, { place, box }] of shownPlacesOf(nodes, held.root, top, resources[expanded])) {
            const entity = entities.get(id), at = entities.get(place), layer = entities.get(box);
            if (entity !== undefined && at !== undefined && layer !== undefined) placed.set(entity, { place: at, box: layer });
        }
    }
    resources[shownPlaces] = placed;
});

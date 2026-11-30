// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { allNodes, loaded, type MapNode, node, parent } from "../../../../model/index.js";
import { attach } from "../../../../view/index.js";
import type { MapFolder } from "../../elements/index.js";
import { expanded, focus, foldFolders, folds, shownPlaces } from "../../model/index.js";
import { places } from "../resource.places.js";
import { surface } from "../resource.surface.js";
import { findSurface } from "../system.find-surface.js";
import { foldPlaces } from "./resource.fold-places.js";
import { drawMap } from "./system.render-map/function.draw-map.js";

/**
 * Draws the map of the document held, as it's loaded and as the folder shown alone or the features expanded change:
 * its heading, the trail of folders from the root to the one shown, and its folders, without what's hidden in collapsed
 * sub-features, each folder open or folded as `folds` shows, each place attached to its node and recorded in `places`,
 * and each fold in `foldPlaces`.
 */
export const renderMap: System = System.create({
    after: [findSurface, foldFolders],
    resources: { changed: [loaded, focus, shownPlaces], is: [surface] },
    lookup: { all: { index: allNodes }, nodes: { query: Query.create({ with: [node] }), optional: [parent] } },
}, ({ resources, lookup }) => {
    const map = resources[surface];
    const held = resources[loaded];
    map.heading = held?.name ?? "";
    map.message = held === null ? "No map loaded. Open this page beside a map.js, or name a map's JSON: ?map=<url>." : "";
    const listed = lookup.all();
    const nodes: MapNode[] = [];
    const entities = new Map<string, Entity>();
    for (let index = 0; index < listed.length; index++) {
        const row = listed.at(index);
        nodes.push(row[node]);
        entities.set(row[node].id, row.entity);
    }
    const shown = resources[focus];
    const trail: Entity[] = [];
    for (let at = shown; at !== null; at = lookup.nodes(at)?.[parent] ?? null) trail.unshift(at);
    map.trail = trail.map(entity => lookup.nodes(entity)?.[node].name ?? "");
    trail.forEach((entity, index) => {
        const crumb = map.crumbAt(index);
        if (crumb !== null) attach(crumb, entity);
    });
    const hidden = new Set<string>();
    for (const [entity, { place }] of resources[shownPlaces]) if (place !== entity) hidden.add(lookup.nodes(entity)?.[node].id ?? "");
    const drawn = new Map<Entity, Element[]>();
    const foldsDrawn = new Map<string, MapFolder>();
    const top = shown === null ? null : lookup.nodes(shown)?.[node].id ?? null;
    const elements = held === null ? [] : drawMap(nodes, held.root, top, { hidden, expanded: resources[expanded], folds: resources[folds] }, (element, id) => {
        const entity = entities.get(id);
        if (entity === undefined) return;
        attach(element, entity);
        const list = drawn.get(entity);
        if (list === undefined) drawn.set(entity, [element]);
        else list.push(element);
    }, (element, key) => foldsDrawn.set(key, element));
    map.content.replaceChildren(...elements);
    resources[places] = drawn;
    resources[foldPlaces] = foldsDrawn;
});

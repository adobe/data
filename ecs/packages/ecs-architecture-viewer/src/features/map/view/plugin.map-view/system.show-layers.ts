// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { allNodes, loaded, type MapNode, node } from "../../../../model/index.js";
import { closedLayers, layersOf } from "../../model/index.js";
import { surface } from "../resource.surface.js";
import { findSurface } from "../system.find-surface.js";

/** Lists the document's layers on the map, each open or closed, as the document or the layers closed change. */
export const showLayers: System = System.create({
    after: [findSurface],
    resources: { changed: [loaded, surface, closedLayers], is: [surface] },
    lookup: { all: { index: allNodes } },
}, ({ lookup, resources }) => {
    const listed = lookup.all();
    const nodes: MapNode[] = [];
    for (let index = 0; index < listed.length; index++) nodes.push(listed.at(index)[node]);
    const closed = resources[closedLayers];
    resources[surface].layers = layersOf(nodes).map(name => ({ name, open: !closed.has(name) }));
});

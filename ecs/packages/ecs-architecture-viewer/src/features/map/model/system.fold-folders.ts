// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { allNodes, type MapNode, node } from "../../../model/index.js";
import { closedLayers } from "./resource.closed-layers.js";
import { folds } from "./resource.folds.js";
import { shownPlaces } from "./resource.shown-places.js";
import { toggledFolds } from "./resource.toggled-folds.js";
import { foldsOf } from "./system.fold-folders/function.folds-of.js";
import { placeNodes } from "./system.place-nodes.js";

/** Keeps how each fold shows, `folds`, as what's shown, the layers closed or the folds toggled change. */
export const foldFolders: System = System.create({
    after: [placeNodes],
    resources: { changed: [shownPlaces, closedLayers, toggledFolds] },
    lookup: { all: { index: allNodes } },
}, ({ lookup, resources }) => {
    const listed = lookup.all();
    const nodes: MapNode[] = [];
    const ids = new Map<Entity, string>();
    for (let index = 0; index < listed.length; index++) {
        const row = listed.at(index);
        nodes.push(row[node]);
        ids.set(row.entity, row[node].id);
    }
    const hidden = new Set<string>();
    for (const [entity, { place }] of resources[shownPlaces]) if (place !== entity) hidden.add(ids.get(entity) ?? "");
    resources[folds] = foldsOf(nodes, hidden, resources[closedLayers], resources[toggledFolds]);
});

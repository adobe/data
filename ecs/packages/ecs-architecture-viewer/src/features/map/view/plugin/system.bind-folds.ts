// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { folds } from "../../model/index.js";
import { layout } from "../resource.layout.js";
import { foldPlaces } from "./resource.fold-places.js";
import { renderMap } from "./system.render-map.js";

/** Opens or folds each folder drawn as its fold shows, counting a change of layout where any opened or folded. */
export const bindFolds: System = System.create({
    after: [renderMap],
    resources: { changed: [folds] },
}, ({ resources }) => {
    let moved = false;
    for (const [key, element] of resources[foldPlaces]) {
        const { foldable, open } = resources[folds].get(key) ?? { foldable: false, open: false };
        element.foldable = foldable;
        if (element.open === open) continue;
        element.open = open;
        moved = true;
    }
    if (moved) resources[layout] = resources[layout] + 1;
});

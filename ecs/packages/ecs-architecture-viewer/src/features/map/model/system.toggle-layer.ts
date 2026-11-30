// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { closedLayers } from "./resource.closed-layers.js";
import { folds } from "./resource.folds.js";
import { toggledFolds } from "./resource.toggled-folds.js";

/** Folds every folder of a layer at once, or opens them again, forgetting the folds toggled in it. */
export const toggleLayer: System<{ readonly layer: string }> = System.create({}, ({ resources }, input: { readonly layer: string }) => {
    const closed = new Set(resources[closedLayers]);
    if (!closed.delete(input.layer)) closed.add(input.layer);
    resources[closedLayers] = closed;
    const shown = resources[folds];
    const toggled = [...resources[toggledFolds]].filter(key => shown.get(key)?.layer !== input.layer);
    if (toggled.length !== resources[toggledFolds].size) resources[toggledFolds] = new Set(toggled);
});

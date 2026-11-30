// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { layout } from "../resource.layout.js";

/** Counts a change of the map's layout, as a folder opens or folds the page zooms or a font loads, or its size changes, so what's drawn over it is drawn again. */
export const relayout: System = System.create({}, ({ resources }) => {
    resources[layout] = resources[layout] + 1;
});

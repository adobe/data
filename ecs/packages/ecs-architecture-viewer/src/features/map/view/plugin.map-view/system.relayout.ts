// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { layout } from "../resource.layout.js";

/** Counts a change of the map's layout, as a folder opens or folds or the window is resized, so what's drawn over it is drawn again. */
export const relayout: System = System.create({}, ({ resources }) => {
    resources[layout] = resources[layout] + 1;
});

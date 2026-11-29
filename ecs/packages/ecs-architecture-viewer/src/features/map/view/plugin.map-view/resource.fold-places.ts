// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapFolder } from "../../elements/index.js";

/** The element of each fold drawn, by its key as `folds` names it, as the map was last drawn. */
export const foldPlaces = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [foldPlaces]: { type: ReadonlyMap<string, MapFolder>; thread: "main" };
    }
}

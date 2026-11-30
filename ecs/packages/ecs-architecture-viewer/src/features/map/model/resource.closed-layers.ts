// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The layers, by name, whose folders the map folds, every one at once, which `toggleLayer` sets. */
export const closedLayers = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [closedLayers]: { type: ReadonlySet<string>; thread: "main" };
    }
}

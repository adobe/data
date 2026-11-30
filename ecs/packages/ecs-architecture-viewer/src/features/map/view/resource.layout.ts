// © 2026 Adobe. MIT License. See /LICENSE for details.

/** How many times the map's layout changed without being drawn again, as a folder opens or folds the page zooms or a font loads, or its size changes. */
export const layout = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [layout]: { type: number; default: 0 };
    }
}

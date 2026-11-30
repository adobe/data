// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * How each fold shows, by its key as `toggledFolds` names it, which `foldFolders` keeps: whether it has anything inside
 * to open, `foldable`, whether it's `open`, and the name of the layer holding it, if any.
 */
export const folds = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [folds]: { type: ReadonlyMap<string, { readonly foldable: boolean; readonly open: boolean; readonly layer: string | null }>; thread: "main" };
    }
}

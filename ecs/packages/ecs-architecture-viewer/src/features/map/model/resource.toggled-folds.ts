// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * The folds opened or folded against how they show by default, which `toggleFold` sets: a folder's id, or, for the
 * modules inside a module, its id and `/*`.
 */
export const toggledFolds = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [toggledFolds]: { type: ReadonlySet<string>; thread: "main" };
    }
}

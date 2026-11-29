// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The ids of the features whose sub-features the map shows, which `toggleFeature` sets. */
export const expanded = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [expanded]: { type: ReadonlySet<string>; thread: "main" };
    }
}

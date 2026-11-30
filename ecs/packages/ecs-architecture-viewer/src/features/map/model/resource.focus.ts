// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The folder the map shows alone, its subtree, or null for the whole app. */
export const focus = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [focus]: { type: Entity | null; default: null; thread: "main" };
    }
}

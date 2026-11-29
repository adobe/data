// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The node under the pointer, or null for none. */
export const hovered = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [hovered]: { type: Entity | null; default: null; thread: "main" };
    }
}

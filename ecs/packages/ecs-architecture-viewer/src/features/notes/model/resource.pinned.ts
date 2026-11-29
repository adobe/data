// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The node whose note is shown in full, or null for none. */
export const pinned = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [pinned]: { type: Entity | null; default: null; thread: "main" };
    }
}

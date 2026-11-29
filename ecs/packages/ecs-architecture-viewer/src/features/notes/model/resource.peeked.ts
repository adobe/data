// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The node whose doc comment shows beside its name, or null for none. */
export const peeked = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [peeked]: { type: Entity | null; default: null; thread: "main" };
    }
}

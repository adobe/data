// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The suite's vector of entities, in the order they were created, for `BM_ChangedComponents` to step through. */
export const listedEntities = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [listedEntities]: { type: readonly Entity[] | null; default: null };
    }
}

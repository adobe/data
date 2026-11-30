// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/**
 * Where each node shows at the current focus and expansion, which `placeNodes` keeps: its `place`, itself or the layer
 * it's hidden in, and its `box`, the layer holding that place.
 */
export const shownPlaces = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [shownPlaces]: { type: ReadonlyMap<Entity, { readonly place: Entity; readonly box: Entity }>; thread: "main" };
    }
}

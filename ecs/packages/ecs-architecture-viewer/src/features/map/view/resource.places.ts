// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/**
 * The elements showing each node, its places, as the map was last drawn: rows, boxes' headings and parts of rows; null
 * until it's drawn.
 */
export const places = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [places]: { type: ReadonlyMap<Entity, readonly Element[]> | null; default: null; thread: "main" };
    }
}

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapLinks } from "../../elements/index.js";

/** The `<map-links>` drawn over the map; null until the map's surface is found. */
export const linkLayer = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [linkLayer]: { type: MapLinks | null; default: null; thread: "main" };
    }
}

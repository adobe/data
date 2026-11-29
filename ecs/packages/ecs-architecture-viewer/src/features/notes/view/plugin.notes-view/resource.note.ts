// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNote } from "../../elements/index.js";

/** The `<map-note>` showing the pinned node in full; null until the map's surface is found. */
export const note = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [note]: { type: MapNote | null; default: null; thread: "main" };
    }
}

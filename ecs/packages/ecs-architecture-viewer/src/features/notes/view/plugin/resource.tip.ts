// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapTip } from "../../elements/index.js";

/** The `<map-tip>` showing the hovered node's doc comment; null until the map's surface is found. */
export const tip = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [tip]: { type: MapTip | null; default: null; thread: "main" };
    }
}

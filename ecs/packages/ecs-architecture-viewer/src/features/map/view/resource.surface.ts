// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureMap } from "../elements/index.js";

/** The page's `<architecture-map>`, which the map is drawn on; null until the page provides it. */
export const surface = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [surface]: { type: ArchitectureMap | null; thread: "main" };
    }
}

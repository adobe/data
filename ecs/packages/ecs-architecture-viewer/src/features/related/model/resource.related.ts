// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The hovered node and its neighbours: every place showing one of them is outlined. Empty while nothing is hovered. */
export const related = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [related]: { type: readonly Entity[]; default: []; thread: "main" };
    }
}

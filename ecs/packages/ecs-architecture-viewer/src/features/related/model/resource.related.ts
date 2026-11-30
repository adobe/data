// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from "@adobe/ecs";

/** The pinned node, the hovered node and their neighbours: every place showing one of them is tinted. Empty while neither is. */
export const related = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [related]: { type: readonly Entity[]; default: []; thread: "main" };
    }
}

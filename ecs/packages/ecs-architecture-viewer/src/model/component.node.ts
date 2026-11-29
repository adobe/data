// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "./type.map-node.js";

/** What the document says of a node: its id, kind, name, place in the source and the facts of its kind. */
export const node = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [node]: { type: MapNode; thread: "main" };
    }
}

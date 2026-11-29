// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "./type.map-node.js";

/** A document as the world takes it: the app's name, its source folder's path for links to an editor, its root's id and its nodes. */
export type MapDocument = {
    readonly name: string;
    readonly source?: string;
    readonly root: string;
    readonly nodes: readonly MapNode[];
};

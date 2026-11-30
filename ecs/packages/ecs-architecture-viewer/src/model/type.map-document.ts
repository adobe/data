// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "./type.map-node.js";

/** A document as the world takes it: the app's name, its template of links to the source, its root's id and its nodes. */
export type MapDocument = {
    readonly name: string;
    readonly links?: { readonly source: string };
    readonly root: string;
    readonly nodes: readonly MapNode[];
};

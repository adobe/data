// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";

/** What drawing a map needs of its document, and where it records the places it draws. */
export type Drawing = {
    readonly byId: ReadonlyMap<string, MapNode>;
    /** Each node's children, in the document's order. */
    readonly childrenOf: (id: string) => readonly MapNode[];
    /** Every system of the app. */
    readonly systems: readonly MapNode[];
    /** Records `element` as a place of the node `id`. */
    readonly place: (element: Element, id: string) => void;
};

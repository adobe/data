// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapFolder } from "../../../elements/index.js";

/** What drawing a map needs of its document, and where it records the places it draws. */
export type Drawing = {
    readonly byId: ReadonlyMap<string, MapNode>;
    /** Each node's children, in the document's order. */
    readonly childrenOf: (id: string) => readonly MapNode[];
    /** Every system of the app shown. */
    readonly systems: readonly MapNode[];
    /** Whether a node is hidden in a collapsed sub-feature, so isn't drawn. */
    readonly hidden: (id: string) => boolean;
    /** Whether a feature's sub-features are expanded; null for a folder that has none to expand. */
    readonly expansion: (id: string) => boolean | null;
    /** How a fold shows, by its key as `folds` names it. */
    readonly fold: (key: string) => { readonly foldable: boolean; readonly open: boolean };
    /** Records `element` as the fold of `key`. */
    readonly folded: (element: MapFolder, key: string) => void;
    /** Records `element` as a place of the node `id`. */
    readonly place: (element: Element, id: string) => void;
};

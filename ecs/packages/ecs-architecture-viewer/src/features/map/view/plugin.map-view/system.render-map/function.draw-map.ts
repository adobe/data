// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import { outsideOf, subtreeOf } from "../../../model/index.js";
import { drawFolders } from "./function.draw-folders.js";
import { drawOutside } from "./function.draw-outside.js";
import type { Drawing } from "./type.drawing.js";

/**
 * The map of `nodes`, in the document's order: the folders the root holds, or, given `focus`, that folder alone, with
 * the stubs of what its links reach outside it: on its left, what they leave, and on its right, what they enter.
 * `place` records each place drawn.
 */
export const drawMap = (nodes: readonly MapNode[], root: string, focus: string | null, place: (element: Element, id: string) => void): readonly Element[] => {
    const byId = new Map(nodes.map(each => [each.id, each]));
    const held = new Map<string, MapNode[]>();
    for (const each of nodes) {
        if (each.parent === undefined) continue;
        const list = held.get(each.parent);
        if (list === undefined) held.set(each.parent, [each]);
        else list.push(each);
    }
    const drawing: Drawing = { byId, childrenOf: id => held.get(id) ?? [], systems: nodes.filter(each => each.kind === "system"), place };
    const shown = focus === null ? null : byId.get(focus);
    if (shown === undefined || shown === null) {
        const folders = drawFolders(drawing, drawing.childrenOf(root).filter(each => each.kind === "folder"));
        return folders === null ? [] : [folders];
    }
    const outside = outsideOf(nodes, subtreeOf(nodes, shown.id));
    const before = drawOutside(drawing, outside.before, true), after = drawOutside(drawing, outside.after, false);
    const folders = drawFolders(drawing, [shown]);
    const row = document.createElement("div");
    row.className = "folders";
    if (before !== null) row.append(before);
    if (folders !== null) row.append(...folders.childNodes);
    if (after !== null) row.append(after);
    return [row];
};

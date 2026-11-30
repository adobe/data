// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapFolder } from "../../../elements/index.js";
import { expandableOf, outsideOf, subtreeOf } from "../../../model/index.js";
import { drawFolders } from "./function.draw-folders.js";
import { drawOutside } from "./function.draw-outside.js";
import type { Drawing } from "./type.drawing.js";

/**
 * The map of `nodes`, in the document's order: the folders the root holds, or, given `focus`, that folder alone, with
 * the stubs of what its links reach outside it: on its left, what they leave, and on its right, what they enter.
 * What's `hidden` in a collapsed sub-feature isn't drawn; a feature with sub-features shows whether they're `expanded`;
 * each folder opens or folds as its fold in `folds` shows. `place` records each place drawn, `folded` each fold.
 */
export const drawMap = (
    nodes: readonly MapNode[], root: string, focus: string | null,
    expansion: { readonly hidden: ReadonlySet<string>; readonly expanded: ReadonlySet<string>; readonly folds: ReadonlyMap<string, { readonly foldable: boolean; readonly open: boolean }> },
    place: (element: Element, id: string) => void, folded: (element: MapFolder, key: string) => void,
): readonly Element[] => {
    const byId = new Map(nodes.map(each => [each.id, each]));
    const held = new Map<string, MapNode[]>();
    for (const each of nodes) {
        if (each.parent === undefined) continue;
        const list = held.get(each.parent);
        if (list === undefined) held.set(each.parent, [each]);
        else list.push(each);
    }
    const expandable = expandableOf(nodes, root);
    const drawing: Drawing = {
        byId, childrenOf: id => held.get(id) ?? [], systems: nodes.filter(each => each.kind === "system" && !expansion.hidden.has(each.id)), place,
        hidden: id => expansion.hidden.has(id), expansion: id => expandable.has(id) ? expansion.expanded.has(id) : null,
        fold: key => expansion.folds.get(key) ?? { foldable: false, open: false }, folded,
    };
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

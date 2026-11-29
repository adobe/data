// © 2026 Adobe. MIT License. See /LICENSE for details.

/** What shows an element: itself, or, where it's in a folded folder, the heading of the outermost folded one. */
export const shownOf = (element: Element): Element => {
    let shown = element;
    for (let folder = element.parentElement?.closest("details"); folder !== null && folder !== undefined; folder = folder.parentElement?.closest("details")) {
        if (!folder.open) shown = folder.querySelector(":scope > summary") ?? folder;
    }
    return shown;
};

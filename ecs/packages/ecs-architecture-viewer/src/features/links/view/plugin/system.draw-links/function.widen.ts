// © 2026 Adobe. MIT License. See /LICENSE for details.
import { MapBox, MapFolder } from "../../../../map/elements/index.js";
import type { Corridor } from "./type.corridor.js";
import type { Face } from "./type.face.js";
import type { Outline } from "./type.outline.js";

/**
 * Widens each gap too narrow for its corridor's tracks by as much as they need, in whole pixels, `wideningTargetOf`.
 * A gap widened before, each in `widened` with how wide it then was, and no wider for it, isn't widened again: what
 * widens it doesn't. Says whether any widened.
 */
export const widen = (
    corridors: readonly { readonly corridor: Corridor; readonly widening: number }[], outlines: readonly Outline[], widened: Map<HTMLElement, Map<string, number>>,
): boolean => {
    let any = false;
    for (const { corridor: { vertical, before, after }, widening } of corridors) {
        if (before === null || after === null || widening <= 0) continue;
        const target = wideningTargetOf(vertical, before, after, outlines);
        if (target === null) continue;
        const gap = after.line - before.line, gaps = widened.get(target.element) ?? new Map<string, number>(), was = gaps.get(target.property);
        if (was !== undefined && Math.abs(gap - was) < 0.5) continue;
        widened.set(target.element, gaps.set(target.property, gap));
        const current = parseFloat(target.element.style.getPropertyValue(target.property)) || 0;
        target.element.style.setProperty(target.property, `${Math.ceil(current + widening - 0.01)}px`);
        any = true;
    }
    return any;
};

/**
 * What widens the gap down (`vertical`) or across between two faces, and how: the folder inside whose border it is,
 * else the folder in a row, or the folder or box in a column, before or after it, or the header above it.
 */
const wideningTargetOf = (vertical: boolean, before: Face, after: Face, outlines: readonly Outline[]): { readonly element: HTMLElement; readonly property: string } | null => {
    const first = outlines[before.owner]?.element ?? null, second = outlines[after.owner]?.element ?? null;
    const bordered = (element: Element | null): HTMLElement | null => element instanceof MapFolder && element.firstElementChild instanceof HTMLElement ? element.firstElementChild : null;
    const inside = before.inner ? bordered(first) : null;
    if (inside !== null) return { element: inside, property: vertical ? "--widen-left" : "--widen-top" };
    const insideAfter = after.inner ? bordered(second) : null;
    if (insideAfter !== null) return { element: insideAfter, property: vertical ? "--widen-right" : "--widen-bottom" };
    if (!vertical && first instanceof HTMLElement && first.classList.contains("map-header")) return { element: first, property: "--widen-below" };
    const lined = (element: HTMLElement): boolean => vertical
        ? element.classList.contains("folders")
        : element.classList.contains("layers") || element.classList.contains("interface") || (element instanceof MapBox && element.variant === "plugin");
    const inLine = (from: Element | null, other: Element | null): HTMLElement | null => {
        for (let at = from; at !== null; at = at.parentElement) {
            const parent = at.parentElement;
            if (at instanceof HTMLElement && parent !== null && lined(parent) && (other === null || !at.contains(other))) return at;
        }
        return null;
    };
    const afterFirst = inLine(first, second);
    if (afterFirst !== null) return { element: afterFirst, property: vertical ? "--widen-after" : "--widen-below" };
    const beforeSecond = inLine(second, first);
    return beforeSecond === null ? null : { element: beforeSecond, property: vertical ? "--widen-before" : "--widen-above" };
};

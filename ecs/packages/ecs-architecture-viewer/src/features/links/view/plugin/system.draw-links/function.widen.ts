// © 2026 Adobe. MIT License. See /LICENSE for details.
import { MapBox, MapFolder } from "../../../../map/elements/index.js";
import type { Corridor } from "./type.corridor.js";
import type { Face } from "./type.face.js";
import type { Outline } from "./type.outline.js";

/**
 * Widens each gap too narrow for its corridor's tracks by as much as they need, in whole pixels, `wideningTargetOf`;
 * then takes back each widening that didn't widen its gap, what bounds it on one side not moving off what bounds it on
 * the other, so no space is added that holds no tracks. Says whether any gap widened.
 */
export const widen = (corridors: readonly { readonly corridor: Corridor; readonly widening: number }[], outlines: readonly Outline[]): boolean => {
    const planned = corridors.flatMap(({ corridor: { vertical, before, after }, widening }) => {
        if (before === null || after === null || widening <= 0) return [];
        const target = wideningTargetOf(vertical, before, after, outlines);
        const first = sideOf(vertical, before, outlines), second = sideOf(vertical, after, outlines);
        if (target === null || first === null || second === null) return [];
        return [{ ...target, widening, first, second, apart: second() - first(), was: "" }];
    });
    for (const each of planned) {
        each.was = each.element.style.getPropertyValue(each.property);
        each.element.style.setProperty(each.property, `${Math.ceil((parseFloat(each.was) || 0) + each.widening - 0.01)}px`);
    }
    // Measured all at once, then taken back last first, so each property gets back what it had.
    const widened = planned.map(each => each.second() - each.first() - each.apart >= 0.5);
    for (let at = planned.length - 1; at >= 0; at--) {
        const each = planned[at];
        if (each === undefined || widened[at] === true) continue;
        if (each.was === "") each.element.style.removeProperty(each.property);
        else each.element.style.setProperty(each.property, each.was);
    }
    return widened.includes(true);
};

/**
 * Where a face's side of its owner's element is now, across (`vertical`) or down: the side of the element nearer the
 * face's line as laid out when it was measured.
 */
const sideOf = (vertical: boolean, face: Face, outlines: readonly Outline[]): (() => number) | null => {
    const outline = outlines[face.owner], element = outline?.element ?? null;
    if (outline === undefined || element === null) return null;
    const low = vertical ? outline.box.left : outline.box.top, high = vertical ? outline.box.right : outline.box.bottom;
    const nearLow = Math.abs(face.line - low) <= Math.abs(face.line - high);
    return () => {
        const rect = element.getBoundingClientRect();
        return vertical ? (nearLow ? rect.left : rect.right) : (nearLow ? rect.top : rect.bottom);
    };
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

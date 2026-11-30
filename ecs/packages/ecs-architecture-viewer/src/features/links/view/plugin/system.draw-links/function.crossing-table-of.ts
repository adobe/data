// © 2026 Adobe. MIT License. See /LICENSE for details.
import { crossingsBetween } from "./function.crossings-between.js";
import type { Shape } from "./type.shape.js";

/**
 * The crossings of links of different `nets` by their `shapes`, `shapeOf`, kept as shapes change: `among` gives how
 * many times the links among some cross links of other nets, a pair among them counted once, as `crossingsAmong`
 * does, from each two links' crossings, without counting them again; `reshape` takes a link's new shape, counting its
 * crossings again, and gives what it had, which `restore` takes back, the last reshaped first.
 */
export const crossingTableOf = (shapes: Shape[], nets: readonly string[]) => {
    const count = shapes.length, table = new Int32Array(count * count), totals = new Float64Array(count);
    /** Sets a link's crossings with each other link. */
    const assign = (link: number, row: Int32Array): void => {
        let total = 0;
        for (let other = 0; other < count; other++) {
            const was = table[link * count + other] ?? 0, now = row[other] ?? 0;
            total += now;
            if (was === now) continue;
            table[link * count + other] = now;
            table[other * count + link] = now;
            totals[other] = (totals[other] ?? 0) + now - was;
        }
        totals[link] = total;
    };
    // Each shape's bounds, so those far from a shape are passed over at once.
    const lefts = new Float64Array(count), rights = new Float64Array(count), tops = new Float64Array(count), bottoms = new Float64Array(count);
    const bound = (link: number): void => {
        const shape = shapes[link];
        lefts[link] = shape?.left ?? Infinity;
        rights[link] = shape?.right ?? -Infinity;
        tops[link] = shape?.top ?? Infinity;
        bottoms[link] = shape?.bottom ?? -Infinity;
    };
    /** A link's crossings with each other, of another net, by their shapes now. */
    const rowOf = (link: number): Int32Array => {
        const row = new Int32Array(count), shape = shapes[link], net = nets[link];
        if (shape === undefined) return row;
        const { left, right, top, bottom } = shape;
        for (let other = 0; other < count; other++) {
            if ((lefts[other] ?? 0) > right || left > (rights[other] ?? 0) || (tops[other] ?? 0) > bottom || top > (bottoms[other] ?? 0)) continue;
            const second = shapes[other];
            if (other !== link && second !== undefined && nets[other] !== net) row[other] = crossingsBetween(shape, second);
        }
        return row;
    };
    for (let link = 0; link < count; link++) bound(link);
    for (let a = 0; a < count; a++) {
        const first = shapes[a];
        if (first === undefined) continue;
        for (let b = a + 1; b < count; b++) {
            const second = shapes[b];
            if (second === undefined || nets[a] === nets[b]) continue;
            const crossings = crossingsBetween(first, second);
            table[a * count + b] = table[b * count + a] = crossings;
            totals[a] = (totals[a] ?? 0) + crossings;
            totals[b] = (totals[b] ?? 0) + crossings;
        }
    }
    const among = (links: readonly number[]): number => {
        let found = 0;
        for (let at = 0; at < links.length; at++) {
            const link = links[at] ?? 0;
            found += totals[link] ?? 0;
            for (let other = at + 1; other < links.length; other++) found -= table[link * count + (links[other] ?? 0)] ?? 0;
        }
        return found;
    };
    const reshape = (link: number, shape: Shape): { readonly shape: Shape; readonly row: Int32Array } => {
        const before = { shape: shapes[link] ?? shape, row: table.slice(link * count, (link + 1) * count) };
        shapes[link] = shape;
        bound(link);
        assign(link, rowOf(link));
        return before;
    };
    const restore = (link: number, before: { readonly shape: Shape; readonly row: Int32Array }): void => {
        shapes[link] = before.shape;
        bound(link);
        assign(link, before.row);
    };
    return { among, reshape, restore };
};

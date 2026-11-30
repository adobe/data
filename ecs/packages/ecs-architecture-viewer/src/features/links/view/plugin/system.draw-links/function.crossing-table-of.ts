// © 2026 Adobe. MIT License. See /LICENSE for details.
import { crossingsBetween } from "./function.crossings-between.js";
import type { Box } from "./type.box.js";
import type { Shape } from "./type.shape.js";
import type { Stretch } from "./type.stretch.js";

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
    // Each shape's runs across and down, each its line and where it runs from and to, packed for the count's hot loop.
    const across = shapes.map(shape => pack(shape.across)), down = shapes.map(shape => pack(shape.down));
    /**
     * A link's crossings with each other, of another net, by their shapes now: those of the links whose bounds meet
     * `region`, where its runs changed, counted again, and the rest as in `row`.
     */
    const rowOf = (link: number, row: Int32Array, region: Box): Int32Array => {
        const shape = shapes[link], net = nets[link], ownAcross = across[link], ownDown = down[link];
        if (shape === undefined || ownAcross === undefined || ownDown === undefined) return row;
        const { left, right, top, bottom } = region;
        for (let other = 0; other < count; other++) {
            if ((lefts[other] ?? 0) > right || left > (rights[other] ?? 0) || (tops[other] ?? 0) > bottom || top > (bottoms[other] ?? 0)) continue;
            const otherAcross = across[other], otherDown = down[other];
            if (other !== link && otherAcross !== undefined && otherDown !== undefined && nets[other] !== net) {
                row[other] = packedCrossings(ownAcross, otherDown) + packedCrossings(otherAcross, ownDown);
            }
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
        const wasAcross = across[link] ?? new Float64Array(), wasDown = down[link] ?? new Float64Array();
        shapes[link] = shape;
        across[link] = pack(shape.across);
        down[link] = pack(shape.down);
        bound(link);
        // Only the links near the runs it lost or gained cross it any differently.
        const region = changedOf(wasAcross, across[link] ?? wasAcross, false, changedOf(wasDown, down[link] ?? wasDown, true, null, shape), shape);
        if (region !== null) assign(link, rowOf(link, before.row.slice(), region));
        return before;
    };
    const restore = (link: number, before: { readonly shape: Shape; readonly row: Int32Array }): void => {
        shapes[link] = before.shape;
        across[link] = pack(before.shape.across);
        down[link] = pack(before.shape.down);
        bound(link);
        assign(link, before.row);
    };
    return { among, reshape, restore };
};

/**
 * The bounds of the packed runs `before` and `after` that differ, down (`vertical`) or across, with `region`'s; null
 * where none does and `region` is null. Runs differing in number differ all, the bounds of `shape`.
 */
const changedOf = (before: Float64Array, after: Float64Array, vertical: boolean, region: Box | null, shape: Box): Box | null => {
    if (before.length !== after.length) return shape;
    let found = region;
    for (let at = 0; at < before.length; at += 3) {
        if (before[at] === after[at] && before[at + 1] === after[at + 1] && before[at + 2] === after[at + 2]) continue;
        for (const runs of [before, after]) {
            const line = runs[at] ?? 0, low = runs[at + 1] ?? 0, high = runs[at + 2] ?? 0;
            const box = vertical ? { left: line, right: line, top: low, bottom: high } : { left: low, right: high, top: line, bottom: line };
            found = found === null ? box : {
                left: Math.min(found.left, box.left), right: Math.max(found.right, box.right), top: Math.min(found.top, box.top), bottom: Math.max(found.bottom, box.bottom),
            };
        }
    }
    return found;
};

/** Runs packed three numbers each: the line each is on, and where it runs from and to along it. */
const pack = (runs: readonly Stretch[]): Float64Array => {
    const packed = new Float64Array(runs.length * 3);
    runs.forEach((run, at) => packed.set([run.at, run.low, run.high], at * 3));
    return packed;
};

/** How many packed runs across cross packed runs down strictly inside both, as `crossingsBetween` counts. */
const packedCrossings = (across: Float64Array, down: Float64Array): number => {
    let count = 0;
    for (let h = 0; h < across.length; h += 3) {
        const y = across[h] ?? 0, from = (across[h + 1] ?? 0) + inset, to = (across[h + 2] ?? 0) - inset;
        for (let v = 0; v < down.length; v += 3) {
            const x = down[v] ?? 0;
            if (from < x && x < to && (down[v + 1] ?? 0) + inset < y && y < (down[v + 2] ?? 0) - inset) count++;
        }
    }
    return count;
};

/** How far inside a run's ends a crossing must be, as `crossingsBetween` takes it. */
const inset = 0.5;

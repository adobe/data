// © 2026 Adobe. MIT License. See /LICENSE for details.
import { crossingsBetween } from "./function.crossings-between.js";
import type { Shape } from "./type.shape.js";

/**
 * The crossings of links of different `nets` by their `shapes`, `shapeOf`, kept as shapes change: `among` gives how
 * many times the links among some cross links of other nets, a pair among them counted once, as `crossingsAmong`
 * does, from each link's crossings with each other, without counting them again; `reshape` takes a link's new shape,
 * counting its crossings again, and gives what it had, which `restore` takes back with its shape.
 */
export const crossingTableOf = (shapes: Shape[], nets: readonly string[]) => {
    const crossings = shapes.map(() => new Map<number, number>()), totals = new Float64Array(shapes.length);
    /** Sets a link's crossings with each other it crosses. */
    const assign = (link: number, found: ReadonlyMap<number, number>): void => {
        const own = crossings[link];
        if (own === undefined) return;
        for (const [other, count] of own) {
            crossings[other]?.delete(link);
            totals[other] = (totals[other] ?? 0) - count;
        }
        let total = 0;
        for (const [other, count] of found) {
            crossings[other]?.set(link, count);
            totals[other] = (totals[other] ?? 0) + count;
            total += count;
        }
        crossings[link] = new Map(found);
        totals[link] = total;
    };
    /** A link's crossings with each other of another net, by their shapes now. */
    const countOf = (link: number): Map<number, number> => {
        const found = new Map<number, number>(), shape = shapes[link], net = nets[link];
        if (shape === undefined) return found;
        shapes.forEach((other, at) => {
            if (at === link || nets[at] === net) return;
            const count = crossingsBetween(shape, other);
            if (count > 0) found.set(at, count);
        });
        return found;
    };
    shapes.forEach((first, a) => {
        for (let b = a + 1; b < shapes.length; b++) {
            const second = shapes[b];
            if (second === undefined || nets[a] === nets[b]) continue;
            const count = crossingsBetween(first, second);
            if (count === 0) continue;
            crossings[a]?.set(b, count);
            crossings[b]?.set(a, count);
            totals[a] = (totals[a] ?? 0) + count;
            totals[b] = (totals[b] ?? 0) + count;
        }
    });
    const among = (links: readonly number[]): number => {
        let count = 0;
        for (const link of links) count += totals[link] ?? 0;
        for (let at = 0; at < links.length; at++) {
            const own = crossings[links[at] ?? 0];
            for (let other = at + 1; other < links.length; other++) count -= own?.get(links[other] ?? 0) ?? 0;
        }
        return count;
    };
    const reshape = (link: number, shape: Shape): { readonly shape: Shape; readonly crossings: ReadonlyMap<number, number> } => {
        const before = { shape: shapes[link] ?? shape, crossings: crossings[link] ?? new Map<number, number>() };
        shapes[link] = shape;
        assign(link, countOf(link));
        return before;
    };
    const restore = (link: number, before: { readonly shape: Shape; readonly crossings: ReadonlyMap<number, number> }): void => {
        shapes[link] = before.shape;
        assign(link, before.crossings);
    };
    return { among, reshape, restore };
};

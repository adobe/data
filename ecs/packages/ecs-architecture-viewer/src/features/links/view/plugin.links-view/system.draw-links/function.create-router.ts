// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";
import type { End } from "./type.end.js";
import type { Point } from "./type.point.js";

/** How far a link keeps from a box. */
const margin = 6;
/** What a bend costs, as so much length. */
const bendCost = 24;
/** What crossing a module's border costs, up or down, and sideways. */
const crossCost = 2000;
const sideCrossCost = 40;
/** What running inside a module costs per unit of length, up or down, and sideways. */
const insideCost = 60;
const insideSideCost = 4;

/** Steps on the grid: right, left, down, up. */
const steps: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * A router over `boxes`, which links go around, and `modules`, which they cross and run inside only at a cost: it finds
 * a link's path between two ends, each one of `ends`, at 90 degrees, as the cheapest on a grid of the lines just outside
 * every box and module and through every end. A path costs its length, plus `bendCost` a bend, plus, for each module, a
 * toll for crossing its border, dear up or down, cheap sideways, and for running inside it, so links stay outside
 * modules until they turn in to a port. A path arrives at its end going the way the end faces. With no path, it gives
 * one bend.
 */
export const createRouter = (boxes: readonly Box[], modules: readonly Box[], ends: readonly Point[]): ((from: End, to: End) => readonly Point[]) => {
    const xs = linesOf([...boxes, ...modules].flatMap(box => [box.left, box.right]), ends.map(end => end.x));
    const ys = linesOf([...boxes, ...modules].flatMap(box => [box.top, box.bottom]), ends.map(end => end.y));
    const nx = xs.length, ny = ys.length, cells = nx * ny;
    // An edge is named by its lower node: horizontal ones from (i, j) to (i + 1, j), vertical ones to (i, j + 1).
    const blockedH = new Uint8Array(cells), blockedV = new Uint8Array(cells);
    for (const box of boxes) block({ left: box.left - margin + 1, right: box.right + margin - 1, top: box.top - margin + 1, bottom: box.bottom + margin - 1 });
    const tollH = new Float64Array(cells), tollV = new Float64Array(cells);
    for (const module of modules) toll(module);
    const xAt = new Map(xs.map((x, index) => [x, index])), yAt = new Map(ys.map((y, index) => [y, index]));
    const search = createSearch(cells * 4);

    function block(box: Box): void {
        // Horizontal edges at a line strictly inside the box, overlapping it; vertical ones alike.
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (let i = Math.max(0, upper(xs, box.left) - 1); i + 1 < nx && xs[i] < box.right; i++) if (xs[i + 1] > box.left) blockedH[i + j * nx] = 1;
        }
        for (let i = upper(xs, box.left); i < nx && xs[i] < box.right; i++) {
            for (let j = Math.max(0, upper(ys, box.top) - 1); j + 1 < ny && ys[j] < box.bottom; j++) if (ys[j + 1] > box.top) blockedV[i + j * nx] = 1;
        }
    }

    function toll(box: Box): void {
        const inX = (x: number): boolean => box.left < x && x < box.right, inY = (y: number): boolean => box.top < y && y < box.bottom;
        const firstX = Math.max(0, upper(xs, box.left) - 1), firstY = Math.max(0, upper(ys, box.top) - 1);
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (let i = firstX; i + 1 < nx && xs[i] < box.right; i++) {
                const a = inX(xs[i]), b = inX(xs[i + 1]);
                tollH[i + j * nx] += a !== b ? sideCrossCost : a ? (xs[i + 1] - xs[i]) * insideSideCost : 0;
            }
        }
        for (let i = upper(xs, box.left); i < nx && xs[i] < box.right; i++) {
            for (let j = firstY; j + 1 < ny && ys[j] < box.bottom; j++) {
                const a = inY(ys[j]), b = inY(ys[j + 1]);
                tollV[i + j * nx] += a !== b ? crossCost : a ? (ys[j + 1] - ys[j]) * insideCost : 0;
            }
        }
    }

    return (from, to) => {
        const si = xAt.get(Math.round(from.x)), sj = yAt.get(Math.round(from.y)), gi = xAt.get(Math.round(to.x)), gj = yAt.get(Math.round(to.y));
        if (si === undefined || sj === undefined || gi === undefined || gj === undefined) return [from, { x: from.x, y: to.y }, to];
        const goalX = xs[gi], goalY = ys[gj];
        // The move arriving at the goal facing its end: right into a left-facing end, left into a right-facing one.
        const arrival = to.side < 0 ? 0 : 1;
        const found = search.run(from.side > 0 ? 0 : 1, si + sj * nx, gi + gj * nx, (cell, move, spend) => {
            const i = cell % nx, j = (cell - i) / nx;
            for (let next = 0; next < 4; next++) {
                const [dx, dy] = steps[next];
                if (next === (move ^ 1)) continue;
                const ni = i + dx, nj = j + dy;
                if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
                const edge = Math.min(i, ni) + Math.min(j, nj) * nx;
                const horizontal = dy === 0;
                if ((horizontal ? blockedH : blockedV)[edge] === 1) continue;
                const target = ni + nj * nx;
                const cost = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + (horizontal ? tollH : tollV)[edge]
                    + (next === move ? 0 : bendCost) + (ni === gi && nj === gj && next !== arrival ? 2 * bendCost : 0);
                spend(target, next, cost, Math.abs(xs[ni] - goalX) + Math.abs(ys[nj] - goalY));
            }
        });
        if (found === null) return [from, { x: from.x, y: to.y }, to];
        return found.map(cell => ({ x: xs[cell % nx], y: ys[Math.floor(cell / nx)] }));
    };
};

/**
 * The grid's lines on one axis: each edge `margin` out, each end's coordinate, and a line between any two more than four
 * margins apart, sorted, each once.
 */
const linesOf = (edges: readonly number[], extra: readonly number[]): number[] => {
    const set = new Set(extra.map(Math.round));
    for (let index = 0; index < edges.length; index += 2) {
        set.add(Math.round(edges[index] - margin));
        set.add(Math.round(edges[index + 1] + margin));
    }
    const sorted = [...set].sort((a, b) => a - b);
    for (let index = 0; index + 1 < sorted.length; index++) if (sorted[index + 1] - sorted[index] > 4 * margin) set.add(Math.round((sorted[index] + sorted[index + 1]) / 2));
    return [...set].sort((a, b) => a - b);
};

/** The index of the first of sorted `values` greater than `value`. */
const upper = (values: readonly number[], value: number): number => {
    let low = 0, high = values.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (values[middle] <= value) low = middle + 1;
        else high = middle;
    }
    return low;
};

/** A cheapest-path search over `states` states, each a cell and the move that reached it, reusing its memory from one search to the next. */
const createSearch = (states: number) => {
    const best = new Float64Array(states), came = new Int32Array(states), stamp = new Uint32Array(states);
    let generation = 0;
    let heapCost = new Float64Array(1024), heapState = new Int32Array(1024), heapSpent = new Float64Array(1024), size = 0;
    const push = (cost: number, state: number, spent: number): void => {
        if (size === heapCost.length) {
            const grow = <T extends Float64Array | Int32Array>(array: T, make: (length: number) => T): T => {
                const next = make(array.length * 2);
                next.set(array);
                return next;
            };
            heapCost = grow(heapCost, length => new Float64Array(length));
            heapState = grow(heapState, length => new Int32Array(length));
            heapSpent = grow(heapSpent, length => new Float64Array(length));
        }
        let at = size++;
        while (at > 0) {
            const above = (at - 1) >> 1;
            if (heapCost[above] <= cost) break;
            heapCost[at] = heapCost[above];
            heapState[at] = heapState[above];
            heapSpent[at] = heapSpent[above];
            at = above;
        }
        heapCost[at] = cost;
        heapState[at] = state;
        heapSpent[at] = spent;
    };
    /** Takes the cheapest entry off the heap into `top`. */
    const top = { state: 0, spent: 0 };
    const pop = (): void => {
        top.state = heapState[0];
        top.spent = heapSpent[0];
        size--;
        const cost = heapCost[size], state = heapState[size], spent = heapSpent[size];
        let at = 0;
        for (;;) {
            const left = at * 2 + 1;
            if (left >= size) break;
            const least = left + 1 < size && heapCost[left + 1] < heapCost[left] ? left + 1 : left;
            if (heapCost[least] >= cost) break;
            heapCost[at] = heapCost[least];
            heapState[at] = heapState[least];
            heapSpent[at] = heapSpent[least];
            at = least;
        }
        heapCost[at] = cost;
        heapState[at] = state;
        heapSpent[at] = spent;
    };
    let spent = 0, from = 0;
    const spend = (cell: number, move: number, cost: number, heuristic: number): void => {
        const state = cell * 4 + move, total = spent + cost;
        if (stamp[state] === generation && total >= best[state]) return;
        stamp[state] = generation;
        best[state] = total;
        came[state] = from;
        push(total + heuristic, state, total);
    };
    return {
        /** The cells of the cheapest path from `start` to `goal`, leaving `start` by `move`, or null when there's none; `expand` spends each move from a cell. */
        run: (move: number, start: number, goal: number, expand: (cell: number, move: number, spend: (cell: number, move: number, cost: number, heuristic: number) => void) => void): number[] | null => {
            generation++;
            size = 0;
            const first = start * 4 + move;
            stamp[first] = generation;
            best[first] = 0;
            came[first] = -1;
            push(0, first, 0);
            while (size > 0) {
                pop();
                const state = top.state;
                if (top.spent > best[state]) continue;
                const cell = state >> 2;
                if (cell === goal) {
                    const cells: number[] = [];
                    for (let at = state; at !== -1; at = came[at]) cells.push(at >> 2);
                    return cells.reverse();
                }
                spent = top.spent;
                from = state;
                expand(cell, state & 3, spend);
            }
            return null;
        },
    };
};

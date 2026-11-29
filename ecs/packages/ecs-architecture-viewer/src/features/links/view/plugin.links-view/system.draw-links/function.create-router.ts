// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";
import type { Point } from "./type.point.js";

/** How far a link keeps from a box, and from a wall on either side. */
const margin = 6;
/** What a bend costs, as so much length. */
const bendCost = 24;
/**
 * How much more than its least possible cost a path is taken to cost on to its end: past 1, the search finds a path
 * that may cost a little more than the cheapest, far sooner.
 */
const greed = 2;

/**
 * A router over `boxes`, which links go around, and `walls`, boxes whose borders links don't cross, running wholly
 * inside or wholly outside each: it finds a link's path between two of `ends`, at 90 degrees, on a grid of the lines
 * just outside every box, just inside and outside every wall, and through every end. A path costs its length plus
 * `bendCost` a bend. Its ends are a link's points just right of an output and just left of an input: it leaves its
 * start going right, up or down, never back left, and arrives at its end going right; with no such path, it gives one
 * that does too, through whatever's in the way.
 */
export const createRouter = (boxes: readonly Box[], walls: readonly Box[], ends: readonly Point[]): ((from: Point, to: Point) => readonly Point[]) => {
    const xs = linesOf([
        ...boxes.flatMap(box => [box.left - margin, box.right + margin]),
        ...walls.flatMap(box => [box.left - margin, box.left + margin, box.right - margin, box.right + margin]),
        ...ends.map(end => end.x),
    ]);
    const ys = linesOf([
        ...boxes.flatMap(box => [box.top - margin, box.bottom + margin]),
        ...walls.flatMap(box => [box.top - margin, box.top + margin, box.bottom - margin, box.bottom + margin]),
        ...ends.map(end => end.y),
    ]);
    const nx = xs.length, ny = ys.length, cells = nx * ny;
    // An edge is named by its lower node: horizontal ones from (i, j) to (i + 1, j), vertical ones to (i, j + 1). Its
    // cost is its length, or Infinity where it crosses a box or a wall.
    const costH = new Float64Array(cells), costV = new Float64Array(cells);
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            costH[i + j * nx] = i + 1 < nx ? xs[i + 1] - xs[i] : Infinity;
            costV[i + j * nx] = j + 1 < ny ? ys[j + 1] - ys[j] : Infinity;
        }
    }
    for (const box of boxes) block({ left: box.left - margin + 1, right: box.right + margin - 1, top: box.top - margin + 1, bottom: box.bottom + margin - 1 });
    for (const box of walls) wall(box);
    const xAt = new Map(xs.map((x, index) => [x, index])), yAt = new Map(ys.map((y, index) => [y, index]));
    const states = cells * 4;
    const best = new Float64Array(states), came = new Int32Array(states), stamp = new Uint32Array(states), closed = new Uint32Array(states);
    const heap = createHeap();
    let generation = 0;

    function block(box: Box): void {
        // Horizontal edges at a line strictly inside the box, overlapping it; vertical ones alike.
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (let i = Math.max(0, upper(xs, box.left) - 1); i + 1 < nx && xs[i] < box.right; i++) if (xs[i + 1] > box.left) costH[i + j * nx] = Infinity;
        }
        for (let i = upper(xs, box.left); i < nx && xs[i] < box.right; i++) {
            for (let j = Math.max(0, upper(ys, box.top) - 1); j + 1 < ny && ys[j] < box.bottom; j++) if (ys[j + 1] > box.top) costV[i + j * nx] = Infinity;
        }
    }

    function wall(box: Box): void {
        // Horizontal edges between its top and bottom reaching across its left or right side; vertical ones alike.
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (const x of [box.left, box.right]) for (let i = Math.max(0, upper(xs, x) - 2); i + 1 < nx && xs[i] <= x; i++) if (xs[i + 1] >= x) costH[i + j * nx] = Infinity;
        }
        for (let i = upper(xs, box.left); i < nx && xs[i] < box.right; i++) {
            for (const y of [box.top, box.bottom]) for (let j = Math.max(0, upper(ys, y) - 2); j + 1 < ny && ys[j] <= y; j++) if (ys[j + 1] >= y) costV[i + j * nx] = Infinity;
        }
    }

    return (from, to) => {
        const si = xAt.get(Math.round(from.x)), sj = yAt.get(Math.round(from.y)), gi = xAt.get(Math.round(to.x)), gj = yAt.get(Math.round(to.y));
        if (si === undefined || sj === undefined || gi === undefined || gj === undefined) return straight(from, to);
        const goalX = xs[gi], goalY = ys[gj], goal = gi + gj * nx;
        // Moves: 0 right, 1 left, 2 down, 3 up. A path starts as if going right, so never back left, and reaches its end going right.
        generation++;
        heap.clear();
        const first = (si + sj * nx) * 4;
        stamp[first] = generation;
        best[first] = 0;
        came[first] = -1;
        heap.push(0, first);
        let found = -1;
        while (heap.size() > 0) {
            const state = heap.pop();
            if (closed[state] === generation) continue;
            closed[state] = generation;
            const cell = state >> 2, move = state & 3, spent = best[state];
            if (cell === goal && move === 0 && state !== first) {
                found = state;
                break;
            }
            const i = cell % nx, j = (cell - i) / nx;
            for (let next = 0; next < 4; next++) {
                if (next === (move ^ 1)) continue;
                let target: number, length: number;
                if (next === 0) {
                    if (i + 1 >= nx) continue;
                    target = cell + 1;
                    length = costH[cell];
                }
                else if (next === 1) {
                    if (i === 0) continue;
                    target = cell - 1;
                    length = costH[cell - 1];
                }
                else if (next === 2) {
                    if (j + 1 >= ny) continue;
                    target = cell + nx;
                    length = costV[cell];
                }
                else {
                    if (j === 0) continue;
                    target = cell - nx;
                    length = costV[cell - nx];
                }
                if (length === Infinity) continue;
                const total = spent + length + (next === move ? 0 : bendCost);
                const reached = target * 4 + next;
                if (stamp[reached] === generation && total >= best[reached]) continue;
                stamp[reached] = generation;
                best[reached] = total;
                came[reached] = state;
                const x = xs[target % nx], y = ys[(target - target % nx) / nx];
                heap.push(total + greed * (Math.abs(x - goalX) + Math.abs(y - goalY)), reached);
            }
        }
        if (found === -1) return straight(from, to);
        const points: Point[] = [];
        for (let at = found; at !== -1; at = came[at]) {
            const cell = at >> 2;
            points.push({ x: xs[cell % nx], y: ys[(cell - cell % nx) / nx] });
        }
        return points.reverse();
    };
};

/**
 * A path from `from` to `to` that leaves and arrives going right, ignoring what's in the way: across the middle where
 * `to` is right of `from`, else down or up from `from`, back left level with the middle, and down or up to `to`.
 */
const straight = (from: Point, to: Point): readonly Point[] => {
    if (to.x > from.x) {
        const middle = Math.round((from.x + to.x) / 2);
        return from.y === to.y ? [from, to] : [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to];
    }
    const level = from.y === to.y ? from.y + 4 * margin : Math.round((from.y + to.y) / 2);
    return [from, { x: from.x + margin, y: from.y }, { x: from.x + margin, y: level }, { x: to.x - margin, y: level }, { x: to.x - margin, y: to.y }, to];
};

/**
 * The grid's lines on one axis: each of `lines`, one four margins past the first and the last, so a path can come
 * round to an end at the edge, and one between any two more than four margins apart, sorted, each once.
 */
const linesOf = (lines: readonly number[]): number[] => {
    const set = new Set(lines.map(Math.round));
    if (set.size > 0) {
        set.add(Math.min(...set) - 4 * margin);
        set.add(Math.max(...set) + 4 * margin);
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

/** A binary heap of states by priority, the least first, reusing its memory from one search to the next. */
const createHeap = () => {
    let priorities = new Float64Array(1024), states = new Int32Array(1024), size = 0;
    return {
        size: (): number => size,
        clear: (): void => {
            size = 0;
        },
        push: (priority: number, state: number): void => {
            if (size === priorities.length) {
                const morePriorities = new Float64Array(size * 2), moreStates = new Int32Array(size * 2);
                morePriorities.set(priorities);
                moreStates.set(states);
                priorities = morePriorities;
                states = moreStates;
            }
            let at = size++;
            while (at > 0) {
                const above = (at - 1) >> 1;
                if (priorities[above] <= priority) break;
                priorities[at] = priorities[above];
                states[at] = states[above];
                at = above;
            }
            priorities[at] = priority;
            states[at] = state;
        },
        pop: (): number => {
            const top = states[0];
            size--;
            const priority = priorities[size], state = states[size];
            let at = 0;
            for (;;) {
                const left = at * 2 + 1;
                if (left >= size) break;
                const least = left + 1 < size && priorities[left + 1] < priorities[left] ? left + 1 : left;
                if (priorities[least] >= priority) break;
                priorities[at] = priorities[least];
                states[at] = states[least];
                at = least;
            }
            priorities[at] = priority;
            states[at] = state;
            return top;
        },
    };
};

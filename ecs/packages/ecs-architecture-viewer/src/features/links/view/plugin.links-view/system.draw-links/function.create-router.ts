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
/**
 * How much more than its least possible cost a path is taken to cost on to its end: past 1, the search finds a path
 * that may cost a little more than the cheapest, far sooner.
 */
const greed = 2;

/**
 * A router over `boxes`, which links go around, and `modules`, which they cross and run inside only at a cost: it finds
 * a link's path between two ends, each one of `ends`, at 90 degrees, on a grid of the lines just outside every box and
 * module and through every end. A path costs its length, plus `bendCost` a bend, plus, for each module, a toll for
 * crossing its border, dear up or down, cheap sideways, and for each unit of length inside it, so links stay outside modules until
 * they turn in to a port. A path arrives at its end going the way the end faces. With no path, it gives one bend.
 */
export const createRouter = (boxes: readonly Box[], modules: readonly Box[], ends: readonly Point[]): ((from: End, to: End) => readonly Point[]) => {
    const xs = linesOf([...boxes, ...modules].flatMap(box => [box.left, box.right]), ends.map(end => end.x));
    const ys = linesOf([...boxes, ...modules].flatMap(box => [box.top, box.bottom]), ends.map(end => end.y));
    const nx = xs.length, ny = ys.length, cells = nx * ny;
    // An edge is named by its lower node: horizontal ones from (i, j) to (i + 1, j), vertical ones to (i, j + 1). Its
    // cost is its length plus its toll, or Infinity where it crosses a box.
    const costH = new Float64Array(cells), costV = new Float64Array(cells);
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            costH[i + j * nx] = i + 1 < nx ? xs[i + 1] - xs[i] : Infinity;
            costV[i + j * nx] = j + 1 < ny ? ys[j + 1] - ys[j] : Infinity;
        }
    }
    for (const module of modules) charge(module);
    for (const box of boxes) block({ left: box.left - margin + 1, right: box.right + margin - 1, top: box.top - margin + 1, bottom: box.bottom + margin - 1 });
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

    function charge(box: Box): void {
        const inX = (x: number): boolean => box.left < x && x < box.right, inY = (y: number): boolean => box.top < y && y < box.bottom;
        const firstX = Math.max(0, upper(xs, box.left) - 1), firstY = Math.max(0, upper(ys, box.top) - 1);
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (let i = firstX; i + 1 < nx && xs[i] < box.right; i++) {
                const inside = Math.min(xs[i + 1], box.right) - Math.max(xs[i], box.left);
                costH[i + j * nx] += (inX(xs[i]) !== inX(xs[i + 1]) ? sideCrossCost : 0) + Math.max(0, inside) * insideSideCost;
            }
        }
        for (let i = upper(xs, box.left); i < nx && xs[i] < box.right; i++) {
            for (let j = firstY; j + 1 < ny && ys[j] < box.bottom; j++) {
                const inside = Math.min(ys[j + 1], box.bottom) - Math.max(ys[j], box.top);
                costV[i + j * nx] += (inY(ys[j]) !== inY(ys[j + 1]) ? crossCost : 0) + Math.max(0, inside) * insideCost;
            }
        }
    }

    return (from, to) => {
        const si = xAt.get(Math.round(from.x)), sj = yAt.get(Math.round(from.y)), gi = xAt.get(Math.round(to.x)), gj = yAt.get(Math.round(to.y));
        if (si === undefined || sj === undefined || gi === undefined || gj === undefined) return [from, { x: from.x, y: to.y }, to];
        const goalX = xs[gi], goalY = ys[gj], goal = gi + gj * nx;
        // Reaching the goal from outside a module holding it costs at least running inside it from its nearest side.
        const around = modules.filter(module => module.left < goalX && goalX < module.right && module.top < goalY && goalY < module.bottom);
        const tolls = around.map(module => Math.min(
            Math.min(goalX - module.left, module.right - goalX) * insideSideCost,
            Math.min(goalY - module.top, module.bottom - goalY) * insideCost,
        ));
        const estimate = (x: number, y: number): number => {
            let cost = Math.abs(x - goalX) + Math.abs(y - goalY);
            for (let at = 0; at < around.length; at++) {
                const module = around[at];
                if (!(module.left < x && x < module.right && module.top < y && y < module.bottom)) cost += tolls[at];
            }
            return greed * cost;
        };
        // Moves: 0 right, 1 left, 2 down, 3 up. A path leaves its start the way it faces, and arrives facing its end.
        const arrival = to.side < 0 ? 0 : 1;
        generation++;
        heap.clear();
        const first = (si + sj * nx) * 4 + (from.side > 0 ? 0 : 1);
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
            if (cell === goal) {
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
                const total = spent + length + (next === move ? 0 : bendCost) + (target === goal && next !== arrival ? 2 * bendCost : 0);
                const reached = target * 4 + next;
                if (stamp[reached] === generation && total >= best[reached]) continue;
                stamp[reached] = generation;
                best[reached] = total;
                came[reached] = state;
                heap.push(total + estimate(xs[target % nx], ys[(target - target % nx) / nx]), reached);
            }
        }
        if (found === -1) return [from, { x: from.x, y: to.y }, to];
        const points: Point[] = [];
        for (let at = found; at !== -1; at = came[at]) {
            const cell = at >> 2;
            points.push({ x: xs[cell % nx], y: ys[(cell - cell % nx) / nx] });
        }
        return points.reverse();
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

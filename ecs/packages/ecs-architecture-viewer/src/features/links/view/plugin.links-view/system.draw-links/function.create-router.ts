// © 2026 Adobe. MIT License. See /LICENSE for details.
import { borderClearance } from "./constant.border-clearance.js";
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import type { Box } from "./type.box.js";
import type { Point } from "./type.point.js";
import type { Router } from "./type.router.js";
import type { Wall } from "./type.wall.js";

/**
 * A router over `boxes`, which links go around, and `walls`, boxes whose borders links don't cross, running wholly
 * inside or wholly outside each: it finds a link's path between two of `ends`, at 90 degrees, on a grid of the lines
 * just outside every box, on each wall's midlines inside it and `wallClearance` outside it, and through every end.
 * Inside a wall, along its sides, it runs only on its midlines, halfway across the gutters. Outside a wall
 * it runs no nearer than `wallClearance`, but straight across to or from its side; it crosses `borders`, the dashed
 * borders of the folders around the walls, but keeps `borderClearance` off them as it runs. It takes the path of fewest
 * bends, and of those the shortest: a bend costs more than any path's length, and the search, estimating what's left
 * by no more than it can cost, finds the cheapest. Its ends are where a link may first turn out of an output and last
 * turn into an input: it leaves its start going right, up or down, and arrives at its end the same way, never going
 * left, the link running on right into its input, a bend more where it arrives down or up; with no such path, it gives
 * one that does too, through whatever's in the way. `covers` says whether a point
 * is on the grid, as each end must be; each path is found once, and given again for the same ends.
 */
export const createRouter = (boxes: readonly Box[], walls: readonly Wall[], borders: readonly Box[], ends: readonly Point[]): Router => {
    const xs = linesOf([
        ...boxes.flatMap(box => [box.left - margin, box.right + margin]),
        ...walls.flatMap(({ border, midlines }) => [border.left - wallClearance, midlines.left, midlines.right, border.right + wallClearance]),
        ...ends.map(end => end.x),
    ]);
    const ys = linesOf([
        ...boxes.flatMap(box => [box.top - margin, box.bottom + margin]),
        ...walls.flatMap(({ border, midlines }) => [border.top - wallClearance, midlines.top, midlines.bottom, border.bottom + wallClearance]),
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
    for (const { border, content, midlines } of walls) {
        wall(border);
        const { left, right, top, bottom } = border, clearance = wallClearance;
        if (content !== null) {
            // Inside, along its sides, only on the midlines of the gutters between it and what it holds.
            for (const [from, to] of [[left, midlines.left], [midlines.left, content.left], [content.right, midlines.right], [midlines.right, right]]) {
                blockVertical({ left: from, right: to, top, bottom });
            }
            for (const [from, to] of [[top, midlines.top], [midlines.top, content.top], [content.bottom, midlines.bottom], [midlines.bottom, bottom]]) {
                blockHorizontal({ left, right, top: from, bottom: to });
            }
        }
        blockVertical({ left: left - clearance, right: left, top: top - clearance, bottom: bottom + clearance });
        blockVertical({ left: right, right: right + clearance, top: top - clearance, bottom: bottom + clearance });
        blockHorizontal({ left: left - clearance, right: right + clearance, top: top - clearance, bottom: top });
        blockHorizontal({ left: left - clearance, right: right + clearance, top: bottom, bottom: bottom + clearance });
    }
    for (const { left, right, top, bottom } of borders) {
        for (const x of [left, right]) blockVertical({ left: x - borderClearance, right: x + borderClearance, top, bottom });
        for (const y of [top, bottom]) blockHorizontal({ left, right, top: y - borderClearance, bottom: y + borderClearance });
    }
    // More than the length of every edge of the grid together, so more than any path's.
    const bend = ny * (xs[nx - 1] - xs[0]) + nx * (ys[ny - 1] - ys[0]) + 1;
    // How many edges are cut along each line, from its start to each node: whether a straight run is open, at once.
    const cutAlongRow = new Int32Array(cells), cutAlongColumn = new Int32Array(cells);
    for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) cutAlongRow[i + j * nx] = cutAlongRow[i - 1 + j * nx] + (costH[i - 1 + j * nx] === Infinity ? 1 : 0);
    for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) cutAlongColumn[j + i * ny] = cutAlongColumn[j - 1 + i * ny] + (costV[i + (j - 1) * nx] === Infinity ? 1 : 0);
    const rowOpen = (j: number, from: number, to: number): boolean => cutAlongRow[Math.max(from, to) + j * nx] === cutAlongRow[Math.min(from, to) + j * nx];
    const columnOpen = (i: number, from: number, to: number): boolean => cutAlongColumn[Math.max(from, to) + i * ny] === cutAlongColumn[Math.min(from, to) + i * ny];
    const xAt = new Map(xs.map((x, index) => [x, index])), yAt = new Map(ys.map((y, index) => [y, index]));
    // A state is a node and the move reaching it; past them, `finish`, reached from the end by the turn on into the input.
    const states = cells * 4, finish = states;
    const best = new Float64Array(states + 1), came = new Int32Array(states + 1), stamp = new Uint32Array(states + 1), closed = new Uint32Array(states + 1);
    const heap = createHeap();
    let generation = 0;

    function block(box: Box): void {
        blockHorizontal(box);
        blockVertical(box);
    }

    function blockHorizontal(box: Box): void {
        // Horizontal edges at a line strictly inside the box, overlapping it.
        for (let j = upper(ys, box.top); j < ny && ys[j] < box.bottom; j++) {
            for (let i = Math.max(0, upper(xs, box.left) - 1); i + 1 < nx && xs[i] < box.right; i++) if (xs[i + 1] > box.left) costH[i + j * nx] = Infinity;
        }
    }

    function blockVertical(box: Box): void {
        // Vertical edges at a line strictly inside the box, overlapping it.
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

    const paths = new Map<string, readonly Point[]>();
    const route = (from: Point, to: Point): readonly Point[] => {
        const key = `${from.x},${from.y},${to.x},${to.y}`;
        const known = paths.get(key);
        if (known !== undefined) return known;
        const path = search(from, to);
        paths.set(key, path);
        return path;
    };
    const covers = (point: Point): boolean => xAt.has(Math.round(point.x)) && yAt.has(Math.round(point.y));
    return { route, covers };

    function search(from: Point, to: Point): readonly Point[] {
        const si = xAt.get(Math.round(from.x)), sj = yAt.get(Math.round(from.y)), gi = xAt.get(Math.round(to.x)), gj = yAt.get(Math.round(to.y));
        if (si === undefined || sj === undefined || gi === undefined || gj === undefined) return straight(from, to);
        const goalX = xs[gi], goalY = ys[gj], goal = gi + gj * nx;
        // Moves: 0 right, 1 left, 2 down, 3 up. A path starts as if going right, so never back left, and reaches its end any way but left.
        generation++;
        heap.clear();
        const first = (si + sj * nx) * 4;
        stamp[first] = generation;
        best[first] = 0;
        came[first] = -1;
        heap.push(0, 0, first);
        let found = -1;
        while (heap.size() > 0) {
            const state = heap.pop();
            if (closed[state] === generation) continue;
            closed[state] = generation;
            if (state === finish) {
                found = came[finish];
                break;
            }
            const cell = state >> 2, move = state & 3, spent = best[state];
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
                const total = spent + length + (next === move ? 0 : bend);
                const reached = target * 4 + next;
                if (stamp[reached] === generation && total >= best[reached]) continue;
                stamp[reached] = generation;
                best[reached] = total;
                came[reached] = state;
                if (target === goal && next !== 1) {
                    // Arriving down or up, the link turns on right into its input: a bend more.
                    const done = total + (next === 0 ? 0 : bend);
                    if (stamp[finish] !== generation || done < best[finish]) {
                        stamp[finish] = generation;
                        best[finish] = done;
                        came[finish] = reached;
                        heap.push(done, 0, finish);
                    }
                }
                const ti = target % nx, tj = (target - ti) / nx, dx = goalX - xs[ti], dy = goalY - ys[tj];
                let bends = bendsTo(next, dx, dy);
                // Straight on to the end, or a turn onto its line, only where that's open; else two bends more at least.
                if (bends === 0 && !rowOpen(tj, ti, gi)) bends = 4;
                else if (bends === 1 && !(columnOpen(ti, tj, gj) && rowOpen(gj, ti, gi))) bends = 3;
                const rest = bends * bend + Math.abs(dx) + Math.abs(dy);
                heap.push(total + rest, rest, reached);
            }
        }
        if (found === -1) return straight(from, to);
        const points: Point[] = [];
        for (let at = found; at !== -1; at = came[at]) {
            const cell = at >> 2;
            points.push({ x: xs[cell % nx], y: ys[(cell - cell % nx) / nx] });
        }
        return points.reverse();
    }
};

/**
 * The fewest bends from a point to one `dx` right and `dy` down of it, going `move` (0 right, 1 left, 2 down, 3 up),
 * and on right from it, with nothing in the way: never more than the fewest around what is.
 */
const bendsTo = (move: number, dx: number, dy: number): number => {
    if (move === 0) return dy === 0 && dx >= 0 ? 0 : dx >= 0 ? 2 : 4;
    if (move === 1) return dy === 0 ? 4 : 2;
    return dx >= 0 && (move === 2 ? dy >= 0 : dy <= 0) ? 1 : 3;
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

/**
 * A binary heap of states by priority, the least first, and of equal priority the least `tie`, reusing its memory from
 * one search to the next.
 */
const createHeap = () => {
    let priorities = new Float64Array(1024), ties = new Float64Array(1024), states = new Int32Array(1024), size = 0;
    const earlier = (at: number, priority: number, tie: number): boolean => priorities[at] < priority || (priorities[at] === priority && ties[at] <= tie);
    const move = (to: number, from: number): void => {
        priorities[to] = priorities[from];
        ties[to] = ties[from];
        states[to] = states[from];
    };
    return {
        size: (): number => size,
        clear: (): void => {
            size = 0;
        },
        push: (priority: number, tie: number, state: number): void => {
            if (size === priorities.length) {
                const morePriorities = new Float64Array(size * 2), moreTies = new Float64Array(size * 2), moreStates = new Int32Array(size * 2);
                morePriorities.set(priorities);
                moreTies.set(ties);
                moreStates.set(states);
                priorities = morePriorities;
                ties = moreTies;
                states = moreStates;
            }
            let at = size++;
            while (at > 0) {
                const above = (at - 1) >> 1;
                if (earlier(above, priority, tie)) break;
                move(at, above);
                at = above;
            }
            priorities[at] = priority;
            ties[at] = tie;
            states[at] = state;
        },
        pop: (): number => {
            const top = states[0];
            size--;
            const priority = priorities[size], tie = ties[size], state = states[size];
            let at = 0;
            for (;;) {
                const left = at * 2 + 1;
                if (left >= size) break;
                const least = left + 1 < size && !earlier(left, priorities[left + 1], ties[left + 1]) ? left + 1 : left;
                if (priorities[least] > priority || (priorities[least] === priority && ties[least] >= tie)) break;
                move(at, least);
                at = least;
            }
            priorities[at] = priority;
            ties[at] = tie;
            states[at] = state;
            return top;
        },
    };
};

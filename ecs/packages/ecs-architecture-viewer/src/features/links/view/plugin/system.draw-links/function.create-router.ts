// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import type { Box } from "./type.box.js";
import type { Clearances } from "./type.clearances.js";
import type { Point } from "./type.point.js";
import type { Router } from "./type.router.js";
import type { Wall } from "./type.wall.js";

/**
 * A router over `boxes`, which links go around, and `walls`, boxes whose borders links don't cross, running wholly
 * inside or wholly outside each: it finds a link's path between two of `ends`, at 90 degrees, on a grid of the lines
 * `clearances` keep links on alongside every border, on each wall's midlines inside it, and through every end. Inside
 * a wall, along its sides, it runs only on its midlines, halfway across the gutters. Alongside every border it keeps
 * the clearance `clearances` sets, but straight across to or from a wall's side, or across a dashed border. It takes the path of fewest
 * bends, and of those the shortest: a bend costs more than any path's length, and the search, estimating what's left
 * by no more than it can cost, finds the cheapest. Its ends are where a link may first turn out of an output and last
 * turn into an input: it leaves its start going right, up or down, and arrives at its end the same way, never going
 * left, the link running on right into its input, a bend more where it arrives down or up; with no such path, it gives
 * one that does too, through whatever's in the way. `covers` says whether a point
 * is on the grid, as each end must be; each path is found once, and given again for the same ends.
 */
export const createRouter = (boxes: readonly Box[], walls: readonly Wall[], clearances: Clearances, ends: readonly Point[]): Router => {
    const xs = linesOf([...clearances.xs, ...walls.flatMap(({ midlines }) => [midlines.left, midlines.right]), ...ends.map(end => end.x)]);
    const ys = linesOf([...clearances.ys, ...walls.flatMap(({ midlines }) => [midlines.top, midlines.bottom]), ...ends.map(end => end.y)]);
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
        const { left, right, top, bottom } = border;
        if (content !== null) {
            // Inside, along its sides, only on the midlines of the gutters between it and what it holds.
            for (const [from, to] of [[left, midlines.left], [midlines.left, content.left], [content.right, midlines.right], [midlines.right, right]]) {
                blockVertical({ left: from, right: to, top, bottom });
            }
            for (const [from, to] of [[top, midlines.top], [midlines.top, content.top], [content.bottom, midlines.bottom], [midlines.bottom, bottom]]) {
                blockHorizontal({ left, right, top: from, bottom: to });
            }
        }
    }
    for (const zone of clearances.horizontal) blockHorizontal(zone);
    for (const zone of clearances.vertical) blockVertical(zone);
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
    const queue = new Queue(), lineXs = Float64Array.from(xs), lineYs = Float64Array.from(ys);
    // Each node's column and row, looked up rather than divided out in the search's hot loop.
    const columnOf = new Int32Array(cells), rowOf = new Int32Array(cells);
    for (let cell = 0; cell < cells; cell++) {
        columnOf[cell] = cell % nx;
        rowOf[cell] = (cell - columnOf[cell]) / nx;
    }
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
    const covers = (point: Point): boolean => xAt.has(point.x) && yAt.has(point.y);
    return { route, covers };

    function search(from: Point, to: Point): readonly Point[] {
        const si = xAt.get(from.x), sj = yAt.get(from.y), gi = xAt.get(to.x), gj = yAt.get(to.y);
        if (si === undefined || sj === undefined || gi === undefined || gj === undefined) return straight(from, to);
        const goalX = xs[gi], goalY = ys[gj], goal = gi + gj * nx;
        // Moves: 0 right, 1 left, 2 down, 3 up. A path starts as if going right, so never back left, and reaches its end any way but left.
        generation++;
        queue.clear(bend);
        const first = (si + sj * nx) * 4;
        stamp[first] = generation;
        best[first] = 0;
        came[first] = -1;
        queue.push(0, 0, first);
        let found = -1;
        while (!queue.empty) {
            const state = queue.pop();
            if (closed[state] === generation) continue;
            closed[state] = generation;
            if (state === finish) {
                found = came[finish];
                break;
            }
            const cell = state >> 2, move = state & 3, spent = best[state];
            const i = columnOf[cell], j = rowOf[cell];
            for (let next = 0; next < 4; next++) {
                if (next === (move ^ 1)) continue;
                let target: number, length: number, ti = i, tj = j;
                if (next === 0) {
                    if (i + 1 >= nx) continue;
                    target = cell + 1;
                    length = costH[cell];
                    ti++;
                }
                else if (next === 1) {
                    if (i === 0) continue;
                    target = cell - 1;
                    length = costH[cell - 1];
                    ti--;
                }
                else if (next === 2) {
                    if (j + 1 >= ny) continue;
                    target = cell + nx;
                    length = costV[cell];
                    tj++;
                }
                else {
                    if (j === 0) continue;
                    target = cell - nx;
                    length = costV[cell - nx];
                    tj--;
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
                        queue.push(done, 0, finish);
                    }
                }
                const dx = goalX - lineXs[ti], dy = goalY - lineYs[tj];
                let bends = bendsTo(next, dx, dy);
                // Straight on to the end, or a turn onto its line, only where that's open; else two bends more at least.
                if (bends === 0 && !rowOpen(tj, ti, gi)) bends = 4;
                else if (bends === 1 && !(columnOpen(ti, tj, gj) && rowOpen(gj, ti, gi))) bends = 3;
                const rest = bends * bend + Math.abs(dx) + Math.abs(dy);
                queue.push(total + rest, rest, reached);
            }
        }
        if (found === -1) return straight(from, to);
        // Its corners only: its ends, and each node where the move into it isn't the move on out of it.
        const points: Point[] = [];
        for (let at = found, after = -1; at !== -1; after = at & 3, at = came[at]) {
            if (after !== -1 && came[at] !== -1 && (at & 3) === after) continue;
            const cell = at >> 2;
            points.push({ x: lineXs[columnOf[cell]], y: lineYs[rowOf[cell]] });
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
        const middle = (from.x + to.x) / 2;
        return from.y === to.y ? [from, to] : [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to];
    }
    const level = from.y === to.y ? from.y + 4 * margin : (from.y + to.y) / 2;
    return [from, { x: from.x + margin, y: from.y }, { x: from.x + margin, y: level }, { x: to.x - margin, y: level }, { x: to.x - margin, y: to.y }, to];
};

/**
 * The grid's lines on one axis: each of `lines`, one four margins past the first and the last, so a path can come
 * round to an end at the edge, and one between any two more than four margins apart, sorted, each once, as measured:
 * an end is on the grid where it's exactly on a line.
 */
const linesOf = (lines: readonly number[]): number[] => {
    const set = new Set(lines);
    if (set.size > 0) {
        set.add(Math.min(...set) - 4 * margin);
        set.add(Math.max(...set) + 4 * margin);
    }
    const sorted = [...set].sort((a, b) => a - b);
    for (let index = 0; index + 1 < sorted.length; index++) if (sorted[index + 1] - sorted[index] > 4 * margin) set.add((sorted[index] + sorted[index + 1]) / 2);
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
 * A queue of states by priority, the least first, and of equal priority the least `tie`, reusing its memory from one
 * search to the next: a binary heap of those of the least of the levels `step` apart priorities come in, those of the
 * levels above set aside unordered until the heap empties, and the state pushed last held out of it while no other
 * pushed since comes before it, so a search going straight on, its next state its least, skips the heap. A class, so
 * its fields keep one shape in the search's hot loop.
 */
class Queue {
    priorities = new Float64Array(1024);
    ties = new Float64Array(1024);
    states = new Int32Array(1024);
    size = 0;
    held = false;
    heldPriority = 0;
    heldTie = 0;
    heldState = 0;
    step = Infinity;
    ceiling = Infinity;
    abovePriorities = new Float64Array(1024);
    aboveTies = new Float64Array(1024);
    aboveStates = new Int32Array(1024);
    aboveSize = 0;

    get empty(): boolean {
        return this.size === 0 && !this.held && this.aboveSize === 0;
    }

    /** Empties it, for priorities in levels `step` apart. */
    clear(step: number): void {
        this.size = 0;
        this.held = false;
        this.aboveSize = 0;
        this.step = step;
        this.ceiling = step;
    }

    push(priority: number, tie: number, state: number): void {
        if (priority >= this.ceiling) {
            this.setAside(priority, tie, state);
            return;
        }
        if (!this.held) {
            this.hold(priority, tie, state);
            return;
        }
        if (priority < this.heldPriority || (priority === this.heldPriority && tie < this.heldTie)) {
            this.heapPush(this.heldPriority, this.heldTie, this.heldState);
            this.hold(priority, tie, state);
            return;
        }
        this.heapPush(priority, tie, state);
    }

    pop(): number {
        if (this.size === 0 && !this.held) this.rise();
        if (this.held) {
            const top = this.priorities[0];
            if (this.size === 0 || this.heldPriority < top || (this.heldPriority === top && this.heldTie <= this.ties[0])) {
                this.held = false;
                return this.heldState;
            }
        }
        return this.heapPop();
    }

    /** Moves those set aside in the least level of them into the heap, in the order they came. */
    private rise(): void {
        let least = Infinity;
        for (let at = 0; at < this.aboveSize; at++) least = Math.min(least, this.abovePriorities[at]);
        this.ceiling = (Math.floor(least / this.step) + 1) * this.step;
        let kept = 0;
        for (let at = 0; at < this.aboveSize; at++) {
            const priority = this.abovePriorities[at], tie = this.aboveTies[at], state = this.aboveStates[at];
            if (priority < this.ceiling) this.heapPush(priority, tie, state);
            else {
                this.abovePriorities[kept] = priority;
                this.aboveTies[kept] = tie;
                this.aboveStates[kept] = state;
                kept++;
            }
        }
        this.aboveSize = kept;
    }

    private setAside(priority: number, tie: number, state: number): void {
        if (this.aboveSize === this.abovePriorities.length) {
            const priorities = new Float64Array(this.aboveSize * 2), ties = new Float64Array(this.aboveSize * 2), states = new Int32Array(this.aboveSize * 2);
            priorities.set(this.abovePriorities);
            ties.set(this.aboveTies);
            states.set(this.aboveStates);
            this.abovePriorities = priorities;
            this.aboveTies = ties;
            this.aboveStates = states;
        }
        this.abovePriorities[this.aboveSize] = priority;
        this.aboveTies[this.aboveSize] = tie;
        this.aboveStates[this.aboveSize] = state;
        this.aboveSize++;
    }

    private hold(priority: number, tie: number, state: number): void {
        this.held = true;
        this.heldPriority = priority;
        this.heldTie = tie;
        this.heldState = state;
    }

    private heapPush(priority: number, tie: number, state: number): void {
        if (this.size === this.priorities.length) this.grow();
        const priorities = this.priorities, ties = this.ties, states = this.states;
        let at = this.size++;
        while (at > 0) {
            const above = (at - 1) >> 1, abovePriority = priorities[above];
            if (abovePriority < priority || (abovePriority === priority && ties[above] <= tie)) break;
            priorities[at] = abovePriority;
            ties[at] = ties[above];
            states[at] = states[above];
            at = above;
        }
        priorities[at] = priority;
        ties[at] = tie;
        states[at] = state;
    }

    private heapPop(): number {
        const priorities = this.priorities, ties = this.ties, states = this.states;
        const top = states[0], size = --this.size;
        const priority = priorities[size], tie = ties[size], state = states[size];
        let at = 0;
        for (;;) {
            const left = at * 2 + 1;
            if (left >= size) break;
            let least = left;
            const right = left + 1;
            if (right < size) {
                const leftPriority = priorities[left], rightPriority = priorities[right];
                if (!(leftPriority < rightPriority || (leftPriority === rightPriority && ties[left] <= ties[right]))) least = right;
            }
            const leastPriority = priorities[least];
            if (leastPriority > priority || (leastPriority === priority && ties[least] >= tie)) break;
            priorities[at] = leastPriority;
            ties[at] = ties[least];
            states[at] = states[least];
            at = least;
        }
        priorities[at] = priority;
        ties[at] = tie;
        states[at] = state;
        return top;
    }

    private grow(): void {
        const priorities = new Float64Array(this.size * 2), ties = new Float64Array(this.size * 2), states = new Int32Array(this.size * 2);
        priorities.set(this.priorities);
        ties.set(this.ties);
        states.set(this.states);
        this.priorities = priorities;
        this.ties = ties;
        this.states = states;
    }
}

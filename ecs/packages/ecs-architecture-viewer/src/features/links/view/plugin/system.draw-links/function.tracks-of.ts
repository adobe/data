// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { TrackItem } from "./type.track-item.js";

/**
 * The tracks of a corridor's nets, `items`, each spanning `low` to `high` along it through its `runs`: the fewest
 * tracks, nets whose spans overlap, or come within `gap` of each other, on different ones, and the tracks ordered
 * across, the first lowest, so the runs' joining runs cross the fewest of the others. A joining run at `at` going on
 * `toward` higher or lower across crosses a run on a track that side of it spanning past `at`. Gives each item's
 * track and how many there are.
 */
export const tracksOf = (items: readonly TrackItem[], gap = 0): { readonly tracks: readonly number[]; readonly count: number } => {
    // The left-edge algorithm: by their starts, each item on the first track free by then, as few tracks as any.
    const order = items.map((_, index) => index).sort((a, b) => (items[a]?.low ?? 0) - (items[b]?.low ?? 0) || a - b);
    const ends: number[] = [], track = new Array<number>(items.length).fill(0);
    for (const index of order) {
        const item = items[index];
        if (item === undefined) continue;
        let free = ends.findIndex(end => end + gap <= item.low);
        if (free === -1) free = ends.push(-Infinity) - 1;
        ends[free] = item.high;
        track[index] = free;
    }
    const count = ends.length;
    const overlaps = (a: number, b: number): boolean => {
        const first = items[a], second = items[b];
        return first !== undefined && second !== undefined && first.low < second.high + gap && second.low < first.high + gap;
    };
    /** The crossings of item `a` placed lower across than item `b`. */
    const crossings = new Map<number, number>();
    const crossingsOf = (a: number, b: number): number => {
        const key = a * items.length + b, known = crossings.get(key);
        if (known !== undefined) return known;
        let found = 0;
        for (const left of items[a]?.runs ?? []) {
            for (const right of items[b]?.runs ?? []) {
                for (const end of left.ends) if (end.toward === 1 && right.low < end.at && end.at < right.high) found++;
                for (const end of right.ends) if (end.toward === -1 && left.low < end.at && end.at < left.high) found++;
            }
        }
        crossings.set(key, found);
        return found;
    };
    /** The crossings of item `a` with the others, each item's track at its place in `ranks`. */
    const costWith = (ranks: readonly number[], a: number): number => {
        let cost = 0;
        const own = ranks[track[a] ?? 0] ?? 0;
        for (let b = 0; b < items.length; b++) {
            if (a === b || track[a] === track[b]) continue;
            const other = ranks[track[b] ?? 0] ?? 0;
            if (own < other) cost += crossingsOf(a, b);
            else if (other < own) cost += crossingsOf(b, a);
        }
        return cost;
    };
    let ranks = Array.from({ length: count }, (_, index) => index);
    const orderTracks = (): void => {
        if (count < 2) return;
        // Between two tracks, the crossings of the first placed lower than the second.
        const between = Array.from({ length: count }, () => new Array<number>(count).fill(0));
        for (let a = 0; a < items.length; a++) {
            for (let b = 0; b < items.length; b++) {
                const from = track[a] ?? 0, to = track[b] ?? 0;
                if (a !== b && from !== to) (between[from] ?? [])[to] = ((between[from] ?? [])[to] ?? 0) + crossingsOf(a, b);
            }
        }
        const costOfOrder = (sequence: readonly number[]): number => {
            let cost = 0;
            for (let i = 0; i < sequence.length; i++) for (let j = i + 1; j < sequence.length; j++) cost += between[sequence[i] ?? 0]?.[sequence[j] ?? 0] ?? 0;
            return cost;
        };
        let best = ranks.map((_, index) => index), bestCost = costOfOrder(best);
        if (count <= 7) {
            // Every order, in lexicographic order, the first cheapest kept.
            const sequence = [...best];
            while (nextPermutation(sequence)) {
                const cost = costOfOrder(sequence);
                if (cost < bestCost) {
                    best = [...sequence];
                    bestCost = cost;
                }
            }
        }
        else {
            // Too many to try every order: those whose being lower costs least first, then moving any one elsewhere
            // while that crosses fewer.
            const score = (track: number): number => (between[track] ?? []).reduce((sum, cost, other) => sum + cost - (between[other]?.[track] ?? 0), 0);
            best = [...best].sort((a, b) => score(a) - score(b) || a - b);
            for (let improved = true, round = 0; improved && round < 50; round++) {
                improved = false;
                for (let from = 0; from < best.length; from++) {
                    const track = best[from] ?? 0;
                    // What moving it past each other track, one by one, saves, and where that saves most.
                    let saving = 0, most = 0, to = from;
                    for (let at = from + 1; at < best.length; at++) {
                        const other = best[at] ?? 0;
                        saving += (between[track]?.[other] ?? 0) - (between[other]?.[track] ?? 0);
                        if (saving > most) [most, to] = [saving, at];
                    }
                    saving = 0;
                    for (let at = from - 1; at >= 0; at--) {
                        const other = best[at] ?? 0;
                        saving += (between[other]?.[track] ?? 0) - (between[track]?.[other] ?? 0);
                        if (saving > most) [most, to] = [saving, at];
                    }
                    if (to === from) continue;
                    best.splice(from, 1);
                    best.splice(to, 0, track);
                    improved = true;
                }
            }
        }
        const placed = new Array<number>(count).fill(0);
        best.forEach((each, rank) => placed[each] = rank);
        ranks = placed;
    };
    orderTracks();
    // Then each item onto another track where it fits, while that crosses fewer.
    for (let round = 0, improved = true; improved && round < 4; round++) {
        improved = false;
        for (let index = 0; index < items.length; index++) {
            const own = track[index] ?? 0;
            // Only its own crossings change as an item moves.
            const cost = costWith(ranks, index);
            for (let other = 0; other < count; other++) {
                if (other === own || items.some((_, each) => each !== index && track[each] === other && overlaps(each, index))) continue;
                if (!track.some((each, at) => at !== index && each === own)) continue;
                track[index] = other;
                if (costWith(ranks, index) < cost) {
                    improved = true;
                    break;
                }
                track[index] = own;
            }
        }
        if (improved) orderTracks();
    }
    return { tracks: track.map(each => ranks[each] ?? 0), count };
};

/** Rearranges `values` into the next order of them, lexicographically; false, leaving them, where they're the last. */
const nextPermutation = (values: number[]): boolean => {
    let pivot = values.length - 2;
    while (pivot >= 0 && (values[pivot] ?? 0) >= (values[pivot + 1] ?? 0)) pivot--;
    if (pivot < 0) return false;
    let swap = values.length - 1;
    while ((values[swap] ?? 0) <= (values[pivot] ?? 0)) swap--;
    [values[pivot], values[swap]] = [values[swap] ?? 0, values[pivot] ?? 0];
    for (let low = pivot + 1, high = values.length - 1; low < high; low++, high--) [values[low], values[high]] = [values[high] ?? 0, values[low] ?? 0];
    return true;
};

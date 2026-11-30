// © 2026 Adobe. MIT License. See /LICENSE for details.
import { spanOf } from "./function.span-of.js";
import { tracksOf } from "./function.tracks-of.js";
import { wideningOf } from "./function.widening-of.js";
import type { Corridor } from "./type.corridor.js";
import type { Face } from "./type.face.js";
import type { Run } from "./type.run.js";

/**
 * Where each of `runs` goes across, each on a track of its corridor, between `faces`: runs on one line, or nearer than
 * `pitch`, whose spans along it overlap share a corridor, its span the free span all of them have; a run off its free
 * span, kept off it by what the router allows there, stays. A corridor's nets take its tracks, `tracksOf`, `pitch`
 * apart, spread evenly about its preferred line, its narrow gap's midline or the line most of its runs are on, moved
 * as little as fits them in its span, and squeezed into it where they don't fit. Corridors whose tracks come nearer
 * than `pitch` to another's where they overlap are one. Each run stays short of the far ends of the runs joining it, so
 * they go on as they did. Gives where each run goes and each corridor, with its tracks and how much wider its gap must
 * be to hold them, `wideningOf`.
 */
export const trackRuns = (runs: readonly Run[], faces: readonly Face[], pitch: number): {
    readonly positions: readonly number[];
    readonly corridors: readonly { readonly corridor: Corridor; readonly count: number; readonly widening: number }[];
} => {
    const spans = runs.map(run => spanOf(faces, run.vertical, run.at, run.low, run.high));
    const movable = runs.map((run, index) => {
        const span = spans[index];
        return span !== undefined && span.low - 0.5 <= run.at && run.at <= span.high + 0.5;
    });
    const parent = runs.map((_, index) => index);
    const rootOf = (index: number): number => {
        let at = index;
        while (parent[at] !== at) at = parent[at] = parent[parent[at] ?? at] ?? at;
        return at;
    };
    const join = (a: number, b: number): boolean => {
        const first = rootOf(a), second = rootOf(b);
        if (first === second) return false;
        parent[Math.max(first, second)] = Math.min(first, second);
        return true;
    };
    const alongOverlap = (a: Run, b: Run, gap: number): boolean => a.vertical === b.vertical && a.low < b.high + gap && b.low < a.high + gap;
    for (let a = 0; a < runs.length; a++) {
        for (let b = a + 1; b < runs.length; b++) {
            const first = runs[a], second = runs[b];
            if (first === undefined || second === undefined || !movable[a] || !movable[b]) continue;
            if (Math.abs(first.at - second.at) < pitch && alongOverlap(first, second, first.net === second.net ? 0 : pitch)) join(a, b);
        }
    }
    const positions = runs.map(run => run.at);
    let corridors: { corridor: Corridor; count: number; widening: number }[] = [];
    for (let round = 0; round < 20; round++) {
        corridors = [];
        const groups = new Map<number, number[]>();
        runs.forEach((_, index) => {
            if (movable[index]) groups.set(rootOf(index), [...groups.get(rootOf(index)) ?? [], index]);
        });
        for (const members of groups.values()) {
            const corridor = corridorOf(runs, spans, members);
            const nets = new Map<string, number[]>();
            for (const member of members) {
                const net = runs[member]?.net ?? "";
                nets.set(net, [...nets.get(net) ?? [], member]);
            }
            const items = [...nets.values()].map(indexes => {
                const own = indexes.flatMap(index => runs[index] ?? []);
                return { low: Math.min(...own.map(run => run.low)), high: Math.max(...own.map(run => run.high)), runs: own, indexes };
            });
            const { tracks, count } = tracksOf(items, pitch);
            const width = (count - 1) * pitch, room = corridor.high - corridor.low;
            const fits = width <= room;
            const step = fits || count < 2 ? pitch : Math.max(0, room) / (count - 1);
            const half = (count - 1) * step / 2;
            const center = fits ? Math.min(Math.max(corridor.preferred, corridor.low + half), corridor.high - half) : (corridor.low + corridor.high) / 2;
            items.forEach((item, at) => {
                const across = center + ((tracks[at] ?? 0) - (count - 1) / 2) * step;
                for (const index of item.indexes) {
                    const run = runs[index];
                    if (run === undefined) continue;
                    let position = across;
                    for (const end of run.ends) position = end.toward === 1 ? Math.min(position, end.far - 1) : Math.max(position, end.far + 1);
                    positions[index] = position;
                }
            });
            corridors.push({ corridor, count, widening: wideningOf(corridor, count, pitch) });
        }
        let merged = false;
        for (let a = 0; a < runs.length; a++) {
            for (let b = a + 1; b < runs.length; b++) {
                const first = runs[a], second = runs[b];
                if (first === undefined || second === undefined || !movable[a] || !movable[b] || first.net === second.net || rootOf(a) === rootOf(b)) continue;
                if (alongOverlap(first, second, 0) && Math.abs((positions[a] ?? 0) - (positions[b] ?? 0)) < pitch - 0.5) merged = join(a, b) || merged;
            }
        }
        if (!merged) break;
    }
    return { positions, corridors };
};

/** The corridor of runs `members`: the free span they all have, and their preferred line. */
const corridorOf = (runs: readonly Run[], spans: readonly ReturnType<typeof spanOf>[], members: readonly number[]): Corridor => {
    let low = -Infinity, high = Infinity, before: Face | null = null, after: Face | null = null, narrow = false;
    const lines = new Map<number, number>();
    for (const member of members) {
        const span = spans[member], run = runs[member];
        if (span === undefined || run === undefined) continue;
        if (span.low > low) [low, before] = [span.low, span.before];
        if (span.high < high) [high, after] = [span.high, span.after];
        narrow ||= span.narrow;
        lines.set(run.at, (lines.get(run.at) ?? 0) + 1);
    }
    const [line] = [...lines].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const preferred = narrow && Number.isFinite(low) && Number.isFinite(high) ? (low + high) / 2 : line?.[0] ?? 0;
    return { vertical: runs[members[0] ?? 0]?.vertical ?? true, runs: members, low, high, before, after, preferred };
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { trackPitch } from "./constant.track-pitch.js";
import { crossingTableOf } from "./function.crossing-table-of.js";
import { shapeOf } from "./function.shape-of.js";
import { moveRun } from "./function.move-run.js";
import { runsOf } from "./function.runs-of.js";
import { tracksOf } from "./function.tracks-of.js";
import type { Point } from "./type.point.js";
import type { Run } from "./type.run.js";
import type { TrackedCorridor } from "./type.tracked-corridor.js";

/**
 * Lessens the crossings of the whole drawing, the links' `points` in their `nets`, rearranging the tracks of each
 * corridor of each of `axes`, its `runs` and their `corridors`, keeping a rearrangement only where it leaves the links
 * on them crossing fewer others, `crossingsAmong`. Corridor by corridor, in order: its nets ordered again, `tracksOf`,
 * by where the runs joining theirs now are, the tracks across having moved after those down were ordered; then each
 * two neighbouring tracks traded, every run on one taking the other's place. Again while any helps, `rounds` times at
 * most. Moves the runs in place, by `moveRun`.
 */
export const uncross = (
    points: Point[][], nets: readonly string[], axes: readonly { readonly runs: readonly Run[]; readonly corridors: readonly TrackedCorridor[] }[], rounds = 4,
): void => {
    const table = crossingTableOf(points.map(shapeOf), nets);
    /** Puts each track's runs at its place, where that leaves them crossing fewer; says whether it did. */
    const tryTracks = (runs: readonly Run[], tracks: readonly (readonly number[])[], places: readonly number[]): boolean => {
        const affected = [...new Set(tracks.flat().flatMap(index => runs[index]?.link ?? []))].sort((a, b) => a - b);
        const before = table.among(affected);
        if (before === 0) return false;
        const saved = affected.map(link => [...points[link] ?? []]);
        tracks.forEach((track, rank) => {
            const place = places[rank];
            for (const index of track) {
                const run = runs[index], own = run === undefined ? undefined : points[run.link];
                if (run !== undefined && own !== undefined && place !== undefined) moveRun(own, run, place);
            }
        });
        const had = affected.map(link => table.reshape(link, shapeOf(points[link] ?? [])));
        if (table.among(affected) < before) return true;
        // Taken back last first, each link's crossings as they were with the others' shapes as they then were.
        for (let at = affected.length - 1; at >= 0; at--) {
            const link = affected[at], own = link === undefined ? undefined : points[link], copy = saved[at], before = had[at];
            if (link === undefined || own === undefined || copy === undefined || before === undefined) continue;
            own.splice(0, own.length, ...copy);
            table.restore(link, before);
        }
        return false;
    };
    /** A corridor's tracks ordered again by where the runs joining its runs now are. */
    const reordered = (runs: readonly Run[], tracks: readonly (readonly number[])[]): number[][] | null => {
        const byNet = new Map<string, number[]>();
        for (const index of tracks.flat()) {
            const run = runs[index];
            if (run !== undefined) byNet.set(run.net, [...byNet.get(run.net) ?? [], index]);
        }
        const groups = [...byNet.values()];
        // Each link's runs as they now are, found once however many of its runs the corridor holds.
        const linkRuns = new Map<number, readonly Run[]>();
        const items = groups.map(indexes => {
            const now = indexes.flatMap(index => {
                const run = runs[index], own = run === undefined ? undefined : points[run.link];
                if (run === undefined || own === undefined) return [];
                const found = linkRuns.get(run.link) ?? runsOf(own, run.vertical, run.link, run.net);
                linkRuns.set(run.link, found);
                return found.filter(each => each.start === run.start);
            });
            return { low: Math.min(...now.map(run => run.low)), high: Math.max(...now.map(run => run.high)), runs: now };
        });
        if (items.some(item => item.runs.length === 0)) return null;
        const { tracks: ranks, count } = tracksOf(items, trackPitch);
        if (count !== tracks.length) return null;
        const next = Array.from({ length: count }, (): number[] => []);
        groups.forEach((indexes, at) => next[ranks[at] ?? 0]?.push(...indexes));
        return next;
    };
    const tracks = axes.map(({ corridors }) => corridors.map(({ tracks }) => tracks.map(track => [...track])));
    for (let round = 0, improved = true; improved && round < rounds; round++) {
        improved = false;
        axes.forEach(({ runs, corridors }, axis) => corridors.forEach(({ places }, at) => {
            const own = tracks[axis]?.[at];
            if (own === undefined || own.length < 2) return;
            const next = reordered(runs, own);
            if (next !== null && next.some((track, rank) => track.join() !== own[rank]?.join()) && tryTracks(runs, next, places)) {
                own.splice(0, own.length, ...next);
                improved = true;
            }
            for (let rank = 0; rank + 1 < own.length; rank++) {
                const traded = own.map((track, each) => each === rank ? own[rank + 1] ?? [] : each === rank + 1 ? own[rank] ?? [] : track);
                if (tryTracks(runs, [own[rank] ?? [], own[rank + 1] ?? []], [places[rank + 1] ?? 0, places[rank] ?? 0])) {
                    own.splice(0, own.length, ...traded);
                    improved = true;
                }
            }
        }));
    }
};

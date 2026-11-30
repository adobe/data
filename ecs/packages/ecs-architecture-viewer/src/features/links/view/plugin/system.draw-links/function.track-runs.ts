// © 2026 Adobe. MIT License. See /LICENSE for details.
import { spanOf } from "./function.span-of.js";
import { tracksOf } from "./function.tracks-of.js";
import { wideningOf } from "./function.widening-of.js";
import type { Corridor } from "./type.corridor.js";
import type { Face } from "./type.face.js";
import type { Run } from "./type.run.js";
import type { TrackedCorridor } from "./type.tracked-corridor.js";

/**
 * Where each of `runs` goes across, each on a track of its corridor, between `faces`: runs on one line, or nearer than
 * `pitch`, whose spans along it overlap share a corridor, its span the free span all of them have; a run off its free
 * span, kept off it by what the router allows there, stays, and so does a pinned one, its corridor's tracks keeping
 * `pitch` off it, its gap holding it as one more, `placesOf`. A corridor's nets take its tracks, `tracksOf`, `pitch`
 * apart, spread evenly about its preferred line, its narrow gap's midline or the line most of its runs are on, moved
 * as little as fits them in its span, fitted between its pins where they break the span, and squeezed into it where
 * they don't fit, its gap widening for them and for the room its pins break up. Corridors whose tracks come nearer
 * than `pitch` to another's where they overlap are one. Each run stays short of the far ends of the runs joining it, so
 * they go on as they did. Gives where each run goes and each corridor, with its tracks, the runs on each, lowest
 * across first, and where each is, and how much wider its gap must be to hold them, `wideningOf`.
 */
export const trackRuns = (runs: readonly Run[], faces: readonly Face[], pitch: number): {
    readonly positions: readonly number[];
    readonly corridors: readonly TrackedCorridor[];
} => {
    // Each run's span among the faces of its own axis only.
    const down = faces.filter(face => face.vertical), across = faces.filter(face => !face.vertical);
    const spans = runs.map(run => spanOf(run.vertical ? down : across, run.vertical, run.at, run.low, run.high));
    const movable = runs.map((run, index) => {
        const span = spans[index];
        return !run.pinned && span !== undefined && span.low - 0.5 <= run.at && run.at <= span.high + 0.5;
    });
    const placed = runs.map((run, index) => run.pinned || movable[index] === true);
    /** Whether two runs may share a corridor: one moves, the other moves or is pinned. */
    const pairs = (a: number, b: number): boolean => (movable[a] === true || movable[b] === true) && placed[a] === true && placed[b] === true;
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
    // Each two runs nearer across than `pitch`, found in order across; joined in any order, a corridor is the same.
    forNear(runs.map(run => run.at), pitch, (a, b) => {
        const first = runs[a], second = runs[b];
        if (first === undefined || second === undefined || !pairs(a, b)) return;
        if (Math.abs(first.at - second.at) < pitch && alongOverlap(first, second, first.net === second.net ? 0 : pitch)) join(a, b);
    });
    const positions = runs.map(run => run.at);
    let corridors: TrackedCorridor[] = [];
    for (let round = 0; round < 20; round++) {
        corridors = [];
        const groups = new Map<number, number[]>();
        runs.forEach((_, index) => {
            if (!placed[index]) return;
            const group = groups.get(rootOf(index));
            if (group === undefined) groups.set(rootOf(index), [index]);
            else group.push(index);
        });
        for (const members of groups.values()) {
            const moving = members.filter(member => movable[member]);
            if (moving.length === 0) continue;
            const corridor = corridorOf(runs, spans, moving);
            const nets = new Map<string, number[]>();
            for (const member of moving) {
                const net = runs[member]?.net ?? "";
                const own = nets.get(net);
                if (own === undefined) nets.set(net, [member]);
                else own.push(member);
            }
            const items = [...nets.values()].map(indexes => {
                const own = indexes.flatMap(index => runs[index] ?? []);
                return { low: Math.min(...own.map(run => run.low)), high: Math.max(...own.map(run => run.high)), runs: own, indexes };
            });
            const { tracks, count } = tracksOf(items, pitch);
            // The lines of pinned runs beside them, which their tracks keep `pitch` off.
            const pins = [...new Set(members.flatMap(member => {
                const run = runs[member];
                return run?.pinned === true && corridor.low - pitch < run.at && run.at < corridor.high + pitch ? [run.at] : [];
            }))].sort((a, b) => a - b);
            const { places, lost } = placesOf(count, corridor, pins, pitch);
            const ranked = places.map((): number[] => []);
            items.forEach((item, at) => {
                const across = places[tracks[at] ?? 0] ?? corridor.preferred;
                ranked[tracks[at] ?? 0]?.push(...item.indexes);
                for (const index of item.indexes) {
                    const run = runs[index];
                    if (run === undefined) continue;
                    let position = across;
                    for (const end of run.ends) position = end.toward === 1 ? Math.min(position, end.far - 1) : Math.max(position, end.far + 1);
                    positions[index] = position;
                }
            });
            const inside = pins.filter(pin => corridor.low <= pin && pin <= corridor.high).length;
            corridors.push({ corridor, count, widening: wideningOf(corridor, count + inside + lost, pitch), tracks: ranked, places });
        }
        let merged = false;
        forNear(positions, pitch - 0.5, (a, b) => {
            const first = runs[a], second = runs[b];
            if (first === undefined || second === undefined || !pairs(a, b) || first.net === second.net || rootOf(a) === rootOf(b)) return;
            if (alongOverlap(first, second, 0) && Math.abs((positions[a] ?? 0) - (positions[b] ?? 0)) < pitch - 0.5) merged = join(a, b) || merged;
        });
        if (!merged) break;
    }
    return { positions, corridors };
};

/**
 * Calls `each` with every two indexes, the lower first, of `lines` nearer than `distance`, and maybe some farther, in
 * no particular order.
 */
const forNear = (lines: readonly number[], distance: number, each: (a: number, b: number) => void): void => {
    const order = lines.map((_, index) => index).sort((a, b) => (lines[a] ?? 0) - (lines[b] ?? 0));
    for (let from = 0; from < order.length; from++) {
        const a = order[from] ?? 0, line = lines[a] ?? 0;
        for (let to = from + 1; to < order.length && (lines[order[to] ?? 0] ?? 0) - line < distance; to++) {
            const b = order[to] ?? 0;
            each(Math.min(a, b), Math.max(a, b));
        }
    }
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

/**
 * Where a corridor's `count` tracks go: `pitch` apart, but where a pinned run's line, of `pins`, lies, `pitch` either
 * side of it; spread evenly about its preferred line and moved as little as keeps them in its span. Where the pins
 * break its span into pieces that don't line up with that spacing, as many as each piece holds, in order. Where they
 * can't fit there, squeezed into it, its pins ignored, and how many tracks the pieces lose to their misalignment, more
 * than the one each pin takes, so its gap widens for them too.
 */
const placesOf = (count: number, { low, high, preferred }: Corridor, pins: readonly number[], pitch: number): { readonly places: number[]; readonly lost: number } => {
    const from = (start: number): number[] => {
        const places: number[] = [];
        for (let at = Math.max(start, low); places.length < count;) {
            const pin = pins.find(line => Math.abs(line - at) < pitch);
            if (pin === undefined) {
                places.push(at);
                at += pitch;
            }
            else at = pin + pitch;
        }
        return places;
    };
    let start = preferred - (count - 1) * pitch / 2;
    for (let round = 0; round < 4; round++) {
        const places = from(start), first = places[0] ?? start, last = places.at(-1) ?? start;
        const shift = Math.min(Math.max(preferred - (first + last) / 2, low - first), Math.max(high - last, low - first));
        if (Math.abs(shift) < 0.01) break;
        start += shift;
    }
    const places = from(start), first = places[0] ?? start, last = places.at(-1) ?? start;
    if (first >= low - 0.5 && last <= high + 0.5) return { places, lost: 0 };
    // The pieces of the span between the pins, each holding as many tracks `pitch` apart as fit in it.
    const pieces: { readonly low: number; readonly high: number }[] = [];
    let piece = low;
    for (const pin of [...pins].sort((a, b) => a - b)) {
        if (pin - pitch >= piece) pieces.push({ low: piece, high: pin - pitch });
        piece = Math.max(piece, pin + pitch);
    }
    if (high >= piece) pieces.push({ low: piece, high });
    const holds = pieces.map(each => Math.floor((each.high - each.low) / pitch + 0.01) + 1);
    const room = holds.reduce((sum, each) => sum + each, 0);
    if (room >= count) {
        const between: number[] = [];
        pieces.forEach((each, at) => {
            for (let rank = 0; rank < (holds[at] ?? 0) && between.length < count; rank++) between.push(each.low + rank * pitch);
        });
        return { places: between, lost: 0 };
    }
    const inside = pins.filter(pin => low <= pin && pin <= high).length;
    const lost = Math.max(0, Math.floor((high - low) / pitch + 0.01) + 1 - inside - room);
    const width = (count - 1) * pitch;
    if (width <= high - low) {
        const center = Math.min(Math.max(preferred, low + width / 2), high - width / 2);
        return { places: Array.from({ length: count }, (_, rank) => center + (rank - (count - 1) / 2) * pitch), lost };
    }
    const step = count < 2 ? 0 : Math.max(0, high - low) / (count - 1);
    return { places: Array.from({ length: count }, (_, rank) => (low + high) / 2 + (rank - (count - 1) / 2) * step), lost };
};

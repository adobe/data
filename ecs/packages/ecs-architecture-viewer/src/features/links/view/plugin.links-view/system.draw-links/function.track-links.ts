// © 2026 Adobe. MIT License. See /LICENSE for details.
import { trackPitch } from "./constant.track-pitch.js";
import { facesOf } from "./function.faces-of.js";
import { moveRun } from "./function.move-run.js";
import { netOf } from "./function.net-of.js";
import { runsOf } from "./function.runs-of.js";
import { trackRuns } from "./function.track-runs.js";
import { uncross } from "./function.uncross.js";
import type { Corridor } from "./type.corridor.js";
import type { Outline } from "./type.outline.js";
import type { Point } from "./type.point.js";
import type { Run } from "./type.run.js";
import type { TrackedCorridor } from "./type.tracked-corridor.js";

/**
 * Puts the runs of `links` sharing a corridor on parallel tracks, `trackRuns`, `trackPitch` apart, between the faces
 * of `outlines`, those down first, then those across: runs through `ports` stay. Where `untangle`, then rearranges the
 * tracks to cross less, `uncross`. Gives the links as moved, and each corridor with how much wider its gap must be to
 * hold its tracks.
 */
export const trackLinks = <Link extends { readonly points: readonly Point[]; readonly kind: string }>(
    links: readonly Link[], ports: readonly Point[], outlines: readonly Outline[], untangle: boolean,
): { readonly links: Link[]; readonly corridors: readonly { readonly corridor: Corridor; readonly widening: number }[] } => {
    const faces = facesOf(outlines), fixed = new Set(ports.map(port => `${port.x},${port.y}`));
    const points = links.map(link => [...link.points]), nets = links.map(netOf);
    const corridors: TrackedCorridor[] = [], tracked: { readonly runs: readonly Run[]; readonly corridors: readonly TrackedCorridor[] }[] = [];
    for (const vertical of axes) {
        const runs = points.flatMap((own, index) => runsOf(own, vertical, index, nets[index] ?? "", fixed));
        const placed = trackRuns(runs, faces, trackPitch);
        runs.forEach((run, index) => {
            const own = points[run.link], across = placed.positions[index];
            if (own !== undefined && across !== undefined && across !== run.at) moveRun(own, run, across);
        });
        corridors.push(...placed.corridors);
        tracked.push({ runs, corridors: placed.corridors });
    }
    if (untangle) uncross(points, nets, tracked);
    const moved = links.map((link, index) => ({ ...link, points: points[index] ?? link.points }));
    return { links: moved, corridors };
};

/** Which runs are put on tracks, `vertical` or not: those down first, then those across, between them as moved. */
const axes = [true, false];

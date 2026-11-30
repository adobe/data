// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Corridor } from "./type.corridor.js";

/**
 * A corridor with its tracks: how many, the indexes of the runs on each, lowest across first, where each is across, and
 * how much wider its gap must be to hold them.
 */
export type TrackedCorridor = {
    readonly corridor: Corridor; readonly count: number; readonly widening: number;
    readonly tracks: readonly (readonly number[])[]; readonly places: readonly number[];
};

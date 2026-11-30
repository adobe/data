// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Face } from "./type.face.js";

/**
 * A corridor links run along side by side: down (`vertical`) or across, its `runs`, the free span across between the
 * nearest faces either side after their clearances, `low` to `high`, the faces bounding it, `before` and `after`, null
 * where nothing is, and its `preferred` line, which its tracks spread evenly either side of.
 */
export type Corridor = {
    readonly vertical: boolean; readonly runs: readonly number[]; readonly low: number; readonly high: number;
    readonly before: Face | null; readonly after: Face | null; readonly preferred: number;
};

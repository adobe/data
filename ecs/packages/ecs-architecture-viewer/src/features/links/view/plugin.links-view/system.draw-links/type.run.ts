// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A straight run of a link that may move sideways onto a track: down (`vertical`) or across, the link's index, its
 * points from `start` to `end`, the line it's on, `at`, from `low` to `high` along it, its `net`, and its `ends`, the
 * runs joining it at either end, each where it joins and which way it goes on from there, `toward` higher or lower
 * across; the run moves only between them, so each goes on the way it did. A `pinned` run, a link's first or last or
 * one through a port, stays, and the tracks of its corridor are placed about it.
 */
export type Run = {
    readonly vertical: boolean; readonly link: number; readonly start: number; readonly end: number; readonly at: number;
    readonly low: number; readonly high: number; readonly net: string; readonly pinned: boolean;
    readonly ends: readonly { readonly at: number; readonly toward: -1 | 1; readonly far: number }[];
};

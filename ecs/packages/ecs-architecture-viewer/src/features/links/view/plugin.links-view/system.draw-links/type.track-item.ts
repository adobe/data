// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A corridor's net: where it starts and ends along the corridor, and its runs, each with the runs joining its ends. */
export type TrackItem = {
    readonly low: number; readonly high: number;
    readonly runs: readonly { readonly low: number; readonly high: number; readonly ends: readonly { readonly at: number; readonly toward: -1 | 1 }[] }[];
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { tracksOf } from "./function.tracks-of.js";

/** Where a run joining a track's run meets it, and which way it goes on. */
const end = (at: number, toward: -1 | 1): { readonly at: number; readonly toward: -1 | 1 } => ({ at, toward });

describe("tracksOf", () => {
    it("takes the fewest tracks: overlapping nets apart, the others sharing", () => {
        const item = (low: number, high: number) => ({ low, high, runs: [] });
        expect(tracksOf([item(0, 10), item(5, 20), item(15, 30), item(25, 40)])).toMatchObject({ count: 2 });
        expect(tracksOf([item(0, 10), item(20, 30)])).toEqual({ tracks: [0, 0], count: 1 });
    });

    it("orders the tracks so a bundle turning the same way doesn't cross itself", () => {
        // Each comes from the left and goes on right: the one coming in higher and leaving higher on the right.
        const z = (low: number, high: number) => ({ low, high, runs: [{ low, high, ends: [end(low, -1), end(high, 1)] }] });
        const { tracks } = tracksOf([z(10, 100), z(20, 110), z(30, 120)]);
        expect(tracks).toEqual([2, 1, 0]);
        // From the left and back left: nested, the outermost run furthest right, round the others.
        const u = (low: number, high: number) => ({ low, high, runs: [{ low, high, ends: [end(low, -1), end(high, -1)] }] });
        expect(tracksOf([u(20, 80), u(10, 90)]).tracks).toEqual([0, 1]);
    });
});

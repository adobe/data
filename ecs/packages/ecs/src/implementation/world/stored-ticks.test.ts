// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { clampAge, clampArray, clampDue, newer, newest, sinceAge, within } from "./ticks.js";

/** Advances a world's tick from `from` by `by`, clamping `stored` whenever a clamp is due, as `advanceTick` does. */
const advance = (stored: Uint32Array, from: number, by: number): number => {
    let now = from;
    for (let due = Math.ceil((from + 1) / clampAge) * clampAge; due <= from + by; due += clampAge) clampArray(stored, now = due);
    return from + by;
};

describe("stored ticks", () => {
    it("compare across 2^32 by their difference", () => {
        const stored = (tick: number): number => tick >>> 0;
        expect(newer(stored(2 ** 32 + 3), 2 ** 32 - 5)).toBe(true);
        expect(newer(stored(2 ** 32 - 6), 2 ** 32 - 5)).toBe(false);
        expect(newer(stored(2 ** 32 - 5), 2 ** 32 - 5)).toBe(false);
        expect(newer(stored(3 * 2 ** 32 + 1), 3 * 2 ** 32)).toBe(true);
        expect(newer(0, -1)).toBe(true);
        expect(newest(stored(2 ** 32 + 1), stored(2 ** 32 - 1))).toBe(1);
    });

    it("stay old once clamped, however long the world runs on", () => {
        const start = 2 ** 32 - 100;
        // A row stamped at the start, then never again.
        const stored = new Uint32Array([start >>> 0]);
        for (const by of [clampAge, 3 * clampAge + 7, 2 ** 32, 3 * 2 ** 32 + 12345]) {
            const ticks = stored.slice();
            const now = advance(ticks, start, by);
            const since = within(now - 10, now);
            expect([by, newer(ticks[0], since)]).toEqual([by, false]);
            // A `lastRun` from before the row, clamped as old as a `lastRun` may be, still finds it newer.
            expect([by, newer(ticks[0], within(start - 1, now))]).toEqual([by, true]);
            // And clamped, the row keeps within the age every comparison holds exact.
            expect(((now - ticks[0]) >>> 0) <= sinceAge).toBe(true);
        }
    });

    it("are clamped once every clampAge ticks", () => {
        expect([clampDue(clampAge), clampDue(clampAge + 1), clampDue(5 * clampAge)]).toEqual([true, false, true]);
    });
});

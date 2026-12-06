// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * Change ticks are stored as the low 32 bits of the world's tick, which counts on as a number. Stored ticks compare by
 * their difference modulo `2 ** 32`, exact while every two compared are less than `2 ** 31` apart. `clampTicks`
 * keeps every stored tick within `clampAge` of the world's tick, and `within` keeps a `lastRun` within `sinceAge`,
 * so any two stay less than `2 ** 30` apart.
 */

/** Stored ticks older than this are raised to it, at most `clampAge` ticks after they reached it. */
export const clampAge = 2 ** 29;
/** A `lastRun` older than this compares as this old: every stored tick is newer. */
export const sinceAge = 2 ** 30;

/** Whether stored tick `tick` is newer than `since`, a tick within `sinceAge` of the world's, or below 0 for every tick. */
export const newer = (tick: number, since: number): boolean => since < 0 || ((tick - since) | 0) > 0;

/** The newer of two stored ticks. */
export const newest = (a: number, b: number): number => ((a - b) | 0) > 0 ? a : b;

/**
 * `since` at the world's tick `now`, kept within `sinceAge`: older than every stored tick, so none compares older than
 * it wrongly. Below 0 it stays, passing every tick.
 */
export const within = (since: number, now: number): number => since < 0 || since >= now - sinceAge - 1 ? since : now - sinceAge - 1;

/** Whether the world's tick reaching `now` is due a clamp of its stored ticks. */
export const clampDue = (now: number): boolean => now % clampAge === 0;

/** Raises each of `ticks` older than `clampAge` at the world's tick `now` to that age. */
export const clampArray = (ticks: Uint32Array, now: number): void => {
    const floor = (now - clampAge) >>> 0;
    for (let k = 0; k < ticks.length; k++) if (((now - ticks[k]) >>> 0) > clampAge) ticks[k] = floor;
};

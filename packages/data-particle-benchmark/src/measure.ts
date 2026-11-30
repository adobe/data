// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ParticleMove } from "./particle-move.js";

export type Timing = { readonly fastest: number; readonly median: number; readonly passes: number };

/** Throws unless one move of 17 particles leaves every visible and enabled position at 1. */
export const check = async (name: string, create: () => ParticleMove): Promise<void> => {
    const test = create();
    const sample = 17;
    await test.setup(sample);
    const before = await test.positions();
    await test.move();
    const after = await test.positions();
    const expected = Math.ceil(sample / 4) * 3;
    if (before.length !== expected || before.every(value => value === 1)) throw new Error(`${name}: wrong positions before moving: ${before}`);
    if (after.length !== expected || !after.every(value => value === 1)) throw new Error(`${name}: wrong positions after moving: ${after}`);
};

/** Moves for 300 ms to warm up, then times each move for two seconds, at least five. */
export const time = async (test: ParticleMove): Promise<Timing> => {
    const warmEnd = performance.now() + 300;
    for (let i = 0; i < 5 || performance.now() < warmEnd; i++) await test.move();
    const times: number[] = [];
    const end = performance.now() + 2000;
    while (times.length < 5 || performance.now() < end) {
        const start = performance.now();
        await test.move();
        times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return { fastest: times[0]!, median: times[times.length >> 1]!, passes: times.length };
};

export const measure = async (create: () => ParticleMove, count: number): Promise<Timing> => {
    const test = create();
    await test.setup(count);
    return time(test);
};

/**
 * The time to stream the bytes a move must touch, 24 read and 12 written per moved particle, at the bandwidth
 * `TypedArray.set` copies at over a working set of the same size: the moved particles' positions and velocities.
 */
export const memoryFloor = async (count: number): Promise<Timing> => {
    const moving = Math.ceil(count / 4);
    const from = new Float32Array(3 * moving).fill(1);
    const to = new Float32Array(3 * moving);
    const { fastest, median, passes } = await time({ setup: () => {}, move: () => { to.set(from); }, positions: () => [] });
    // A copy touches 24 bytes per moved particle, a move 36.
    return { fastest: fastest * 1.5, median: median * 1.5, passes };
};

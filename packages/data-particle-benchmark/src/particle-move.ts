// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * One way of storing particles and moving them. Particle `i` has position `i + 1` and velocity `-i` on each axis, is
 * visible when `i` is even and enabled when `(i >> 1)` is even, so a quarter are both. A move adds velocity to
 * position for each visible and enabled particle; after one move every such position is 1.
 */
export type ParticleMove = {
    readonly setup: (count: number) => void | Promise<void>;
    readonly move: () => void | Promise<void>;
    /** Every axis of every visible and enabled particle's position, in any order. */
    readonly positions: () => number[] | Promise<number[]>;
};

export const isVisible = (i: number): boolean => i % 2 === 0;
export const isEnabled = (i: number): boolean => (i >> 1) % 2 === 0;

export const shuffle = <T>(array: T[]): T[] => {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j]!, array[i]!];
    }
    return array;
};

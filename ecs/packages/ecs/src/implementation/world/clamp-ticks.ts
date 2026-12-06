// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { State } from './state.js';
import { clampAge, clampArray, clampDue, sinceAge } from './ticks.js';

/** A logical tick raised to the clamp's floor at `now`, if older. */
const raised = (tick: number, now: number): number => tick < now - clampAge ? now - clampAge : tick;

/**
 * Raises every stored tick older than `clampAge` at the world's tick `now` to that age, and every tick of an event a
 * `lastRun` is compared with, so none ages past what a comparison holds exact.
 */
export const clampTicks = (state: State, now: number): void => {
    for (const archetype of state.archetypes) {
        for (const storage of archetype.storages) {
            if (!storage.ticked) continue;
            for (const ticks of [storage.added, storage.changed, storage.chunkAdded, storage.chunkChanged, storage.blockAdded, storage.blockChanged]) clampArray(ticks, now);
            storage.columnChanged = raised(storage.columnChanged, now);
        }
    }
    for (let id = 0; id < state.written.length; id++) state.written[id] = raised(state.written[id], now);
    state.valuesWritten = raised(state.valuesWritten, now);
    for (const index of state.indexes.values()) {
        index.changed = raised(index.changed, now);
        index.moved = raised(index.moved, now);
        const { hash, sorted } = index;
        if (hash !== null) {
            clampArray(hash.ticks, now);
            for (const ticks of hash.watched.values()) clampArray(ticks, now);
            hash.cleared = raised(hash.cleared, now);
        }
        if (sorted !== null) {
            clampArray(sorted.ticks, now);
            clampArray(sorted.tree, now);
            for (const watch of sorted.watched.values()) {
                clampArray(watch.ticks, now);
                clampArray(watch.tree, now);
            }
            sorted.cleared = raised(sorted.cleared, now);
        }
    }
    const floor = (now - clampAge) >>> 0;
    for (const seen of state.resourcesSeen.values()) if (((now - seen.tick) >>> 0) > clampAge) seen.tick = floor;
};

/** Advances the world's tick to its next run's, and keeps its stored ticks comparable. */
export const advanceTick = (state: State): number => {
    const tick = ++state.tick;
    state.memory.oldestTick = (tick - sinceAge - 1) >>> 0;
    if (clampDue(tick)) clampTicks(state, tick);
    return tick;
};

/** Moves a world that ran nothing to tick `tick`, with every tick it stored so far at it. */
export const moveTicks = (state: State, tick: number): void => {
    state.tick = tick;
    state.memory.oldestTick = (tick - sinceAge - 1) >>> 0;
    for (const archetype of state.archetypes) {
        for (const storage of archetype.storages) {
            if (!storage.ticked) continue;
            for (const ticks of [storage.added, storage.changed, storage.chunkAdded, storage.chunkChanged, storage.blockAdded, storage.blockChanged]) ticks.fill(tick);
        }
    }
    for (const seen of state.resourcesSeen.values()) seen.tick = tick >>> 0;
};

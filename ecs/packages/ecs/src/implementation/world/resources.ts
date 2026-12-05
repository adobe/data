// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype, Storage } from './archetype.js';
import { indexOf, entityArchetype, entityRow, reserve } from './entities.js';
import { idOf, type Key, type State } from './state.js';
import { synchronizeAlone } from './synchronize.js';
import { addCommand, createBuffer, spawnCommand } from './buffer.js';
import { pushValues } from './commands.js';
import { labelOf } from '../../interface/registry/index.js';

/** Resources are components on one entity, so they share storage, ticks and sync with every other component. */
export type ResourceCell = { readonly storage: Storage; readonly row: number };

/**
 * A resource's value before anything writes it: the one given at the world's creation, or the start the world made
 * for it, so a fresh `Map` or `Set` is one value however often it's read.
 */
export const initialOf = (state: State, key: Key): unknown => state.initial.has(key) ? state.initial.get(key) : state.starts[idOf(state, key)];

/**
 * Adds any missing resources with their initial values, as their own sync point, between runs; commands that are
 * pending stay for the next run.
 */
export const ensureResources = (state: State, keys: Iterable<Key>): void => {
    const index = state.resourceEntity < 0 ? -1 : indexOf(state.resourceEntity);
    const archetype = index < 0 ? undefined : state.archetypes[entityArchetype(state.entities, index)];
    const values: { [key: Key]: unknown } = {};
    for (const key of keys) {
        const id = idOf(state, key);
        // A joined thread's object starts there; the world holds none of its values.
        if (archetype?.storageById[id] === undefined) values[key] = state.remote[id] === undefined ? initialOf(state, key) : state.starts[id];
    }
    if (Reflect.ownKeys(values).length === 0) return;
    const buffer = createBuffer();
    if (index < 0) {
        state.resourceEntity = reserve(state.entities);
        pushValues(state, buffer, spawnCommand, state.resourceEntity, values);
    }
    else {
        pushValues(state, buffer, addCommand, state.resourceEntity, values);
    }
    synchronizeAlone(state, buffer);
};

/** Sets a resource as its own sync point, between runs, so systems see the change as they see any write. */
export const setResource = (state: State, key: Key, value: unknown): void => {
    if (findResource(state, key) === undefined) {
        // No registered system uses it yet; it starts at this value when one does.
        state.initial.set(key, value);
        return;
    }
    const buffer = createBuffer();
    pushValues(state, buffer, addCommand, state.resourceEntity, { [key]: value });
    synchronizeAlone(state, buffer);
};

/** Where a resource lives now, or `undefined` if no registered system uses it. Valid until the next sync point. */
export const findResource = (state: State, key: Key): ResourceCell | undefined => {
    if (state.resourceEntity < 0) return undefined;
    const index = indexOf(state.resourceEntity);
    const storage = state.archetypes[entityArchetype(state.entities, index)]?.storageById[idOf(state, key)];
    return storage === undefined ? undefined : { storage, row: entityRow(state.entities, index) };
};

/** Where a resource lives now. Valid until the next sync point. */
/** The archetype of the entity holding the resources, whose rows' storages GPU copies are kept by. */
export const resourceArchetype = (state: State): Archetype | undefined => state.archetypes[entityArchetype(state.entities, indexOf(state.resourceEntity))];

export const resourceCell = (state: State, key: Key): ResourceCell => {
    const index = indexOf(state.resourceEntity);
    const archetype = state.archetypes[entityArchetype(state.entities, index)];
    const storage = archetype?.storageById[idOf(state, key)];
    if (storage === undefined) throw new Error(`Resource "${labelOf(key)}" isn't in this world.`);
    return { storage, row: entityRow(state.entities, index) };
};

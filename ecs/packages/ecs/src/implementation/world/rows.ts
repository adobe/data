// © 2026 Adobe. MIT License. See /LICENSE for details.
import { newer } from './ticks.js';
import type { Entity } from '../../interface/entity/entity.js';
import type { Resolved } from '../../interface/system/declaration.js';
import type { SystemLookupLists } from '../../interface/system/access.js';
import type { Commands } from '../../interface/system/commands.js';
import { bytesOf, samePath, type Layout, type TypedArray, type View } from '../../interface/registry/layout.js';
import { stampChanged, writeF32Lanes, writeGeneral, writeOf, type Archetype, type Storage } from './archetype.js';
import { readCell, writeCell } from './cells.js';
import { readString, writeString } from './strings.js';
import { archetypeWord, entityArchetype, entityRow, entityWords, generationOf, generationScale, generationWord, indexOf, locate, rowWord } from './entities.js';
import { ownTag } from './move-log.js';
import { resourceCell } from './resources.js';
import { labelOf } from '../../interface/registry/names.js';
import { idOf, type Key, type State } from './state.js';
import { tablesReader } from './tables-read.js';
import { holdsValuesOf } from './where.js';
import { combine, contributed, identityOf, type ReductionTarget } from './reductions.js';
import { createIndexLookup, type Since } from './index-lookups.js';
import type { WorldIndex } from './indexes.js';

/**
 * What an accessor row reads and writes: a storage, or a joined thread's view of one. A joined thread's own objects
 * have `tags`, the world's tags of their rows, which a write marks as the thread's own value.
 */
export type RowStorage = Pick<Storage, "layout" | "views" | "strings" | "values" | "write" | "ticked" | "added" | "changed" | "chunkAdded" | "chunkChanged" | "blockAdded" | "blockChanged" | "tags">;

/** What a row binds to: an archetype, or a joined thread's view of one. */
export type RowArchetype = { readonly id: number; readonly entities: Float64Array; readonly storageById: readonly (RowStorage | undefined)[] };

/**
 * What rows need of their world: layouts by component id, the rows made so far, the running system's tick, and on a
 * joined thread, that its strings are read out of their records, since only the world's thread holds their values.
 */
export type RowHost = { readonly layouts: readonly Layout[]; readonly rows: Map<string, Row>; readonly tick: number; readonly records?: true };

/** One declared component's storage in the archetype a row is bound to, and the typed array its scalar leaves are read through. */
type Slot = { storage: RowStorage; view: TypedArray; value: unknown };

/**
 * An accessor row for the declared components of a system. `bind` points it at an archetype's storages and `index`
 * selects the row. Reads copy linear values out; writes replace the whole value and stamp `changed` with the running
 * system's tick.
 */
export type Row = {
    readonly value: object;
    index: number;
    entities: Float64Array;
    /** Points the row at another archetype's storages. Views are replaced only at sync points, so a binding lasts a pass. */
    readonly bind: (archetype: RowArchetype) => void;
};

/** A constant storage's value, a shared component's its archetype's, found once per binding. */
const constantOf = (storage: RowStorage): unknown => storage.layout.kind === "constant" ? storage.layout.value : undefined;

/** Chosen once per component, so a read doesn't dispatch on the layout; tuples of f32 lanes are read as array literals. */
const getterOf = (host: RowHost, layout: Layout, slot: Slot, row: Row): () => unknown => {
    // A shared component's value is the bound archetype's.
    if (layout.kind === "constant" && layout.shared === true) return () => slot.value;
    if (layout.kind === "constant") {
        const { value } = layout;
        return () => value;
    }
    if (layout.kind === "object" || (layout.kind === "string" && host.records !== true)) return () => slot.storage.values[row.index];
    if (layout.kind === "string") return () => readString(slot.storage, row.index);
    const { write, unitStride, unitOffset, lanes } = writeOf(layout);
    if (write === writeF32Lanes && lanes === 2) return () => {
        const { view } = slot;
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1]];
    };
    if (write === writeF32Lanes && lanes === 3) return () => {
        const { view } = slot;
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1], view[base + 2]];
    };
    if (write === writeF32Lanes && lanes === 4) return () => {
        const { view } = slot;
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1], view[base + 2], view[base + 3]];
    };
    if (write !== writeGeneral && write !== writeF32Lanes) return () => slot.view[row.index * unitStride + unitOffset];
    return () => layout.read(slot.storage.views, row.index);
};

/** A shared component's setter, which fails its system: its value is its archetype's. */
const sharedSetterOf = (key: Key): (value: unknown) => void => () => {
    throw new Error(`"${labelOf(key)}" is shared: its value is its archetype's, so give it another with commands.add rather than assigning it.`);
};

const setterOf = (host: RowHost, layout: Layout, slot: Slot, row: Row): (value: unknown) => void => {
    if (layout.kind === "constant") return () => stampChanged(slot.storage, row.index, host.tick);
    if (layout.kind === "object") return value => {
        const { storage } = slot;
        const { index } = row;
        storage.values[index] = value;
        // A joined thread's own object: the world's tag says its value is the thread's.
        if (storage.tags.length !== 0) storage.tags[index] = ownTag;
        stampChanged(storage, index, host.tick);
    };
    if (layout.kind === "string") return value => {
        const { storage } = slot;
        writeString(storage, row.index, value);
        stampChanged(storage, row.index, host.tick);
    };
    const { write, unitStride, unitOffset, lanes } = writeOf(layout);
    // Array values of f32 lanes and scalars are stored directly, converting as `layout.write` does.
    if (write === writeF32Lanes) return value => {
        const { storage, view } = slot;
        const { index } = row;
        if (Array.isArray(value)) {
            const base = index * unitStride + unitOffset;
            for (let i = 0; i < lanes; i++) view[base + i] = Number(value[i]);
        }
        else layout.write(storage.views, index, value);
        stampChanged(storage, index, host.tick);
    };
    if (write !== writeGeneral) return value => {
        const { index } = row;
        slot.view[index * unitStride + unitOffset] = Number(value);
        stampChanged(slot.storage, index, host.tick);
    };
    return value => {
        const { storage } = slot;
        layout.write(storage.views, row.index, value);
        stampChanged(storage, row.index, host.tick);
    };
};

/** The view a slot's scalar leaves are read through: their own for a scalar or f32 lanes, unused otherwise. */
const viewOf = (storage: RowStorage): TypedArray => {
    const { layout } = storage;
    return layout.kind === "linear" && storage.write !== writeGeneral ? storage.views[layout.leaves[0].view] : storage.views.f32;
};

const storageOf = (archetype: RowArchetype, id: number): RowStorage => {
    const storage = archetype.storageById[id];
    // A system matches only archetypes with every component it reads or writes.
    if (storage === undefined) throw new Error(`Archetype ${archetype.id} lacks component ${id}.`);
    return storage;
};

const slotOf = (archetype: RowArchetype, id: number): Slot => {
    const storage = storageOf(archetype, id);
    return { storage, view: viewOf(storage), value: constantOf(storage) };
};

/** Points `slot` at `archetype`'s storage of component `id`, allocating nothing, since rows bind once per archetype a run. */
const bindSlot = (slot: Slot, archetype: RowArchetype, id: number): void => {
    const storage = storageOf(archetype, id);
    slot.storage = storage;
    slot.view = viewOf(storage);
    slot.value = constantOf(storage);
};

/** An optional component's getter where the archetype lacks it, and its setter, which fails its system. */
const absentGetter = (): undefined => undefined;
const absentSetterOf = (key: Key): (value: unknown) => void => () => {
    throw new Error(`An entity lacks "${labelOf(key)}", optional in its system: add it with commands.add rather than assigning it.`);
};

/** A present optional component's setter, which fails its system for `undefined`: that removes nothing. */
const presentSetterOf = (key: Key, set: (value: unknown) => void): (value: unknown) => void => value => {
    if (value === undefined) throw new Error(`"${labelOf(key)}" was assigned undefined, which removes nothing: remove it with commands.remove.`);
    set(value);
};

/**
 * A row of an archetype's `keys`. `absent` is undefined for a member and, for an optional component, whether the
 * archetype lacks it: one it lacks reads as `undefined` and assigning it fails its system, and one it has fails its
 * system when assigned `undefined`.
 */
export const createRow = (host: RowHost, archetype: RowArchetype, keys: readonly Key[], ids: readonly number[], writes: readonly Key[], absent: readonly (boolean | undefined)[] = []): Row => {
    const slots = ids.map((id, i): Slot | undefined => absent[i] === true ? undefined : slotOf(archetype, id));
    // Its own prototype gives the row its own root map. Rows built from `{}` share one, and defining an accessor with a
    // different getter than an existing transition's makes V8 switch the object to slow dictionary properties.
    const value: object = Object.create({});
    const row: Row = {
        value,
        index: 0,
        entities: archetype.entities,
        bind: next => {
            row.entities = next.entities;
            for (let i = 0; i < ids.length; i++) {
                const slot = slots[i];
                if (slot !== undefined) bindSlot(slot, next, ids[i]);
            }
        },
    };
    Object.defineProperty(value, "entity", { get: () => row.entities[row.index], enumerable: true });
    keys.forEach((key, i) => {
        const layout = host.layouts[ids[i]];
        const slot = slots[i];
        // A shared component is never assigned, whatever the build saw: assigning it fails its system, saying why.
        const shared = layout.kind === "constant" && layout.shared === true;
        Object.defineProperty(value, key, slot === undefined ? {
            get: absentGetter,
            set: shared ? sharedSetterOf(key) : writes.includes(key) ? absentSetterOf(key) : undefined,
            enumerable: true,
        } : {
            get: getterOf(host, layout, slot, row),
            set: shared ? sharedSetterOf(key) : !writes.includes(key) ? undefined : absent[i] === false ? presentSetterOf(key, setterOf(host, layout, slot, row)) : setterOf(host, layout, slot, row),
            enumerable: true,
        });
    });
    return row;
};

/** The row a shared-class row's value reads through, as its accessors' `this`. */
const rowOfValue = Symbol("row");

/** A row of shared class: its slots are its own, for the accessors every row of its shape shares. */
type SharedRow = Row & { readonly slots: Slot[] };

/** A shared-class row's value, as its accessors see it. */
type SharedValue = { readonly [rowOfValue]: SharedRow };

/** As `getterOf`, but one function for every row of a shape, finding its row and slot through the value. */
const sharedGetterOf = (host: RowHost, layout: Layout, i: number): (this: SharedValue) => unknown => {
    if (layout.kind === "constant" && layout.shared === true) return function (this: SharedValue): unknown {
        return this[rowOfValue].slots[i].value;
    };
    if (layout.kind === "constant") {
        const { value } = layout;
        return () => value;
    }
    if (layout.kind === "object" || (layout.kind === "string" && host.records !== true)) return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        return row.slots[i].storage.values[row.index];
    };
    if (layout.kind === "string") return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        return readString(row.slots[i].storage, row.index);
    };
    const { write, unitStride, unitOffset, lanes } = writeOf(layout);
    if (write === writeF32Lanes && lanes === 2) return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        const { view } = row.slots[i];
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1]];
    };
    if (write === writeF32Lanes && lanes === 3) return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        const { view } = row.slots[i];
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1], view[base + 2]];
    };
    if (write === writeF32Lanes && lanes === 4) return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        const { view } = row.slots[i];
        const base = row.index * unitStride + unitOffset;
        return [view[base], view[base + 1], view[base + 2], view[base + 3]];
    };
    if (write !== writeGeneral && write !== writeF32Lanes) return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        return row.slots[i].view[row.index * unitStride + unitOffset];
    };
    return function (this: SharedValue): unknown {
        const row = this[rowOfValue];
        return layout.read(row.slots[i].storage.views, row.index);
    };
};

const sharedEntity = function (this: SharedValue): number {
    const row = this[rowOfValue];
    return row.entities[row.index];
};

/**
 * Makes read-only accessor rows for `keys` whose values share one hidden class: every value's own accessors are the
 * same functions, finding the row through the value. A body reading many rows at once, as a list's, sees one map.
 */
export const sharedRows = (host: RowHost, keys: readonly Key[], ids: readonly number[]): (archetype: RowArchetype) => Row => {
    const prototype = {};
    const getters = keys.map((_, i) => sharedGetterOf(host, host.layouts[ids[i]], i));
    return archetype => {
        const value: object = Object.create(prototype);
        const row: SharedRow = {
            value,
            index: 0,
            entities: archetype.entities,
            slots: ids.map(id => slotOf(archetype, id)),
            bind: next => {
                row.entities = next.entities;
                for (let i = 0; i < ids.length; i++) bindSlot(row.slots[i], next, ids[i]);
            },
        };
        Object.defineProperty(value, rowOfValue, { value: row });
        Object.defineProperty(value, "entity", { get: sharedEntity, enumerable: true });
        for (let i = 0; i < keys.length; i++) Object.defineProperty(value, keys[i], { get: getters[i], enumerable: true });
        return row;
    };
};

/**
 * Binds a read-only accessor row of its own, for the parents an `up` system reads, to an archetype. It isn't shared,
 * so binding it never moves the row a system runs over, even when both read the same components.
 */
export const parentBinder = (state: State, reads: readonly Key[]): (archetype: Archetype) => Row => {
    const ids = reads.map(key => idOf(state, key));
    let row: Row | null = null;
    return archetype => {
        if (row === null) row = createRow(state, archetype, reads, ids, []);
        else row.bind(archetype);
        return row;
    };
};

/**
 * Binds the accessor row for `reads` and `writes` to an archetype. The row is shared by every system of its host that
 * declares the same ones, so a body sees one row shape whichever system or archetype it runs over. A host's systems
 * run one at a time, so a binding lasts for one system's pass over one archetype. `idOfKey` gives each key's component.
 */
export const rowBinderOf = <A extends RowArchetype>(host: RowHost, idOfKey: (key: Key) => number, reads: readonly Key[], writes: readonly Key[], optional: readonly Key[] = []): (archetype: A) => Row => {
    const keys = [...new Set([...reads, ...writes])];
    const ids = keys.map(idOfKey);
    const signature = keys.map((key, i) => writes.includes(key) ? `${ids[i]}w` : `${ids[i]}`).join(",");
    /** The positions in `keys` of optional components, whose presence in an archetype picks its row. */
    const optionals = keys.flatMap((key, i) => optional.includes(key) ? [i] : []);
    if (optionals.length === 0) return archetype => {
        let row = host.rows.get(signature);
        if (row === undefined) {
            row = createRow(host, archetype, keys, ids, writes);
            host.rows.set(signature, row);
        }
        else row.bind(archetype);
        return row;
    };
    // Each pattern of which optional components an archetype has is a row of its own, so no read checks per row. The
    // pattern marks every key, `-` for a member and `0` or `1` for an optional one absent or present, so systems with
    // the same keys but other optional ones never share a row.
    const absent: (boolean | undefined)[] = keys.map(() => undefined);
    return archetype => {
        let pattern = signature + "|";
        for (let i = 0, next = 0; i < keys.length; i++) {
            if (optionals[next] !== i) {
                pattern += "-";
                continue;
            }
            next++;
            absent[i] = archetype.storageById[ids[i]] === undefined;
            pattern += absent[i] ? "0" : "1";
        }
        let row = host.rows.get(pattern);
        if (row === undefined) {
            row = createRow(host, archetype, keys, ids, writes, [...absent]);
            host.rows.set(pattern, row);
        }
        else row.bind(archetype);
        return row;
    };
};

/** The accessor row binder for main-thread systems of a world. */
export const rowBinder = (state: State, reads: readonly Key[], writes: readonly Key[], optional: readonly Key[] = []): (archetype: Archetype) => Row =>
    rowBinderOf<Archetype>(state, key => idOf(state, key), reads, writes, optional);

/**
 * A lookup's matcher, with its component ids resolved once. `find` returns the row of a live entity that matches, or -1,
 * leaving its archetype in `archetype`.
 */
const createMatcher = (state: State, lookup: SystemLookupLists) => {
    const ids = (keys: readonly Key[] | undefined): number[] => (keys ?? []).map(key => idOf(state, key));
    const read = ids(lookup.read);
    const has = ids("has" in lookup ? lookup.has : undefined);
    const not = ids("not" in lookup ? lookup.not : undefined);
    // What it reads but its optional components, which an entity it finds may lack.
    const optional = ids("optional" in lookup ? lookup.optional : undefined);
    const required = read.filter(id => !optional.includes(id));
    const where = "where" in lookup ? lookup.where : undefined;
    const holds = where === undefined ? null : holdsValuesOf(state, where, true);
    if (typeof holds === "symbol") throw new Error(`A lookup's query's where names "${labelOf(holds)}", which isn't a shared component.`);
    /** Whether an archetype matches, which holds while its generation does: the last one checked, and its answer. */
    let checked: Archetype | null = null;
    let checkedGeneration = -1;
    let matched = false;
    const matches = (archetype: Archetype): boolean => {
        if (archetype === checked && archetype.generation === checkedGeneration) return matched;
        const { storageById } = archetype;
        let ok = !archetype.resource;
        for (let i = 0; i < required.length && ok; i++) if (storageById[required[i]] === undefined) ok = false;
        for (let i = 0; i < has.length && ok; i++) if (storageById[has[i]] === undefined) ok = false;
        for (let i = 0; i < not.length && ok; i++) if (storageById[not[i]] !== undefined) ok = false;
        if (ok && holds !== null && !holds(archetype)) ok = false;
        checked = archetype;
        checkedGeneration = archetype.generation;
        matched = ok;
        // A new array, so a body holding the last one's keeps it.
        if (ok) matcher.storages = read.map(id => storageById[id]);
        return ok;
    };
    const matcher = {
        read,
        archetype: null as Archetype | null,
        /** By component read, its storage in `archetype`, or undefined for an optional one it lacks. */
        storages: read.map((): Storage | undefined => undefined) as readonly (Storage | undefined)[],
        find: (entity: Entity): number => {
            const { entities } = state;
            const index = indexOf(entity);
            if (index >= entities.length) return -1;
            const { table } = entities;
            const word = index * entityWords;
            const id = table[word + archetypeWord];
            // An entity is its index plus its generation times 2^32, which one multiply tells for every whole one.
            const generation = table[word + generationWord];
            if (id < 0 || (generation * generationScale + index !== entity && generation !== generationOf(entity))) return -1;
            const archetype = state.archetypes[id];
            if (!matches(archetype)) return -1;
            const row = table[word + rowWord];
            // While sync systems run, rows spawned in the same sync point aren't alive yet.
            if (state.born !== null && row >= (state.born.get(archetype.id) ?? Infinity)) return -1;
            matcher.archetype = archetype;
            return row;
        },
    };
    return matcher;
};

const readAt = (archetype: Archetype, row: number, id: number): unknown => {
    const storage = archetype.storageById[id];
    return storage === undefined ? undefined : readCell(storage, row);
};

/** What a lookup by entity reading nothing gives every entity it finds. */
export const emptyRow: object = {};

/** A lookup by entity's row with `changed`: its `read` values by component, and `changed`. */
export type ChangedRow = { [key: Key]: unknown; changed: boolean };

/** A row for a lookup's `read` and `changed`, every field present from the start, so its writes keep one hidden class. */
export const changedRowOf = (keys: readonly Key[]): ChangedRow => {
    const row: ChangedRow = { changed: false };
    for (let i = 0; i < keys.length; i++) row[keys[i]] = undefined;
    return row;
};

/**
 * Whether a component of `ids` may have changed in an archetype's row after `since`: its row's or its column's tick is
 * newer, or it keeps no ticks, so it's unknown.
 */
const changedAt = (archetype: Archetype, row: number, ids: readonly number[], since: number): boolean => {
    if (since < 0) return true;
    const { storageById } = archetype;
    for (let i = 0; i < ids.length; i++) {
        const storage = storageById[ids[i]];
        if (storage === undefined || !storage.ticked || newer(storage.changed[row], since) || storage.columnChanged > since) return true;
    }
    return false;
};

/**
 * A lookup returning `read` values keyed by component, for main-thread systems: a new object each call, the shared
 * empty one for a lookup reading nothing, and with `changed` one row reused, its `changed` as of `since`.
 */
export const createObjectLookup = (state: State, lookup: SystemLookupLists, since: Since) => {
    if ("write" in lookup && lookup.write !== undefined && lookup.write.length > 0) return createWritableLookup(state, lookup, lookup.write, since);
    const matcher = createMatcher(state, lookup);
    const keys = lookup.read ?? [];
    const watched = "index" in lookup ? undefined : lookup.changed;
    if (watched !== undefined) {
        const ids = watched.map(key => idOf(state, key));
        const found = changedRowOf(keys);
        return (entity: Entity): object | null => {
            const row = matcher.find(entity);
            const { archetype } = matcher;
            if (row < 0 || archetype === null) return null;
            for (let i = 0; i < keys.length; i++) found[keys[i]] = readAt(archetype, row, matcher.read[i]);
            found.changed = changedAt(archetype, row, ids, since.value);
            return found;
        };
    }
    if (keys.length === 0) return (entity: Entity): object | null => matcher.find(entity) < 0 ? null : emptyRow;
    return (entity: Entity): object | null => {
        const row = matcher.find(entity);
        const { archetype } = matcher;
        if (row < 0 || archetype === null) return null;
        const values: { [key: Key]: unknown } = {};
        for (let i = 0; i < keys.length; i++) values[keys[i]] = readAt(archetype, row, matcher.read[i]);
        return values;
    };
};

/**
 * A lookup with `write`, for main-thread systems: the accessor row of the entity it found, one per archetype, reused,
 * whose `write` components assign in place and stamp that row changed with the running system's tick.
 */
const createWritableLookup = (state: State, lookup: SystemLookupLists, writes: readonly Key[], since: Since) => {
    const matcher = createMatcher(state, lookup);
    const keys = lookup.read ?? [];
    const optional = "optional" in lookup ? lookup.optional ?? [] : [];
    const watched = "index" in lookup || lookup.changed === undefined ? null : lookup.changed.map(key => idOf(state, key));
    /** By archetype, its row and the generation it was made for: an archetype reclaimed and used again holds others. */
    const rows = new Map<Archetype, { readonly row: Row; readonly generation: number }>();
    /** The last row bound, its archetype, and the tick it was bound at: storages move only between runs. */
    let last: Row | null = null;
    let lastArchetype: Archetype | null = null;
    let lastTick = -1;
    return (entity: Entity): object | null => {
        const index = matcher.find(entity);
        const { archetype } = matcher;
        if (index < 0 || archetype === null) return null;
        if (archetype === lastArchetype && state.tick === lastTick && last !== null) {
            last.index = index;
            if (watched !== null) Reflect.set(last.value, "changed", changedAt(archetype, index, watched, since.value));
            return last.value;
        }
        const made = rows.get(archetype);
        let row = made === undefined || made.generation !== archetype.generation ? undefined : made.row;
        if (row === undefined) {
            const absent = keys.map((key, i) => optional.includes(key) ? archetype.storageById[matcher.read[i]] === undefined : undefined);
            row = createRow(state, archetype, keys, matcher.read, writes, absent);
            if (watched !== null) Object.defineProperty(row.value, "changed", { value: false, writable: true, enumerable: true });
            rows.set(archetype, { row, generation: archetype.generation });
        }
        // Storages move only at sync points, but a row outlives them, so it's bound to where they are now.
        else row.bind(archetype);
        row.index = index;
        last = row;
        lastArchetype = archetype;
        lastTick = state.tick;
        if (watched !== null) Reflect.set(row.value, "changed", changedAt(archetype, index, watched, since.value));
        return row.value;
    };
};

/**
 * A lookup returning `read` values in declared order, for kernels: a new array each call, and with `changed` one array
 * reused, whether a component it watches may have changed after `since` last.
 */
export const createArrayLookup = (state: State, lookup: SystemLookupLists, since: Since) => {
    const watched = "index" in lookup ? undefined : lookup.changed;
    const writes = "write" in lookup && (lookup.write?.length ?? 0) > 0;
    return watched === undefined ? createPlainArrayLookup(state, lookup, writes) : createChangedArrayLookup(state, lookup, watched.map(key => idOf(state, key)), since, writes);
};

/**
 * What a kernel writes through a lookup with `write`: `store` writes leaf `path` of the `read`th component of the row a
 * result found, which holds that row and its storages last, and `stamp` stamps it changed; `stampAt` stamps a storage's row.
 */
const writerOf = (state: State, read: readonly number[]) => {
    /** By read and path, where its leaf is: found once. */
    const places = new Map<string, LeafPlace | null>();
    const placeOf = (index: number, path: readonly (number | string)[]): LeafPlace | null => {
        const key = `${index}:${JSON.stringify(path)}`;
        let place = places.get(key);
        if (place === undefined) places.set(key, place = leafPlaceOf(state, read[index], path));
        return place;
    };
    /** The row a result found, and its archetype's storages of what the lookup reads. */
    const rowOf = (found: readonly unknown[]): number => Number(found[found.length - 2]);
    const storageOf = (found: readonly unknown[], index: number): Storage | undefined => {
        const storages: unknown = found[found.length - 1];
        return Array.isArray(storages) ? storages[index] : undefined;
    };
    return {
        store: (found: readonly unknown[], index: number, path: readonly (number | string)[], value: unknown): void => {
            const storage = storageOf(found, index);
            const place = placeOf(index, path);
            if (storage === undefined || place === null) throw new Error("A kernel writes a value through a lookup that isn't in linear memory.");
            storage.views[place.view][rowOf(found) * place.stride + place.offset] = Number(value);
        },
        stamp: (found: readonly unknown[], index: number, tick: number): void => {
            const storage = storageOf(found, index);
            if (storage !== undefined) stampChanged(storage, rowOf(found), tick);
        },
        stampAt: (storage: Storage | undefined, row: number, tick: number): void => {
            if (storage !== undefined) stampChanged(storage, row, tick);
        },
    };
};

const createChangedArrayLookup = (state: State, lookup: SystemLookupLists, ids: readonly number[], since: Since, writes: boolean) => {
    const matcher = createMatcher(state, lookup);
    const { read } = matcher;
    // A lookup that writes holds the row it found and its storages after its values.
    const values = new Array<unknown>(read.length + (writes ? 3 : 1));
    const find = (entity: Entity): readonly unknown[] | null => {
        const row = matcher.find(entity);
        const { archetype } = matcher;
        if (row < 0 || archetype === null) return null;
        for (let i = 0; i < read.length; i++) values[i] = readAt(archetype, row, read[i]);
        values[read.length] = changedAt(archetype, row, ids, since.value);
        if (writes) {
            values[read.length + 1] = row;
            values[read.length + 2] = matcher.storages;
        }
        return values;
    };
    return writes ? Object.assign(find, writerOf(state, read)) : find;
};

/**
 * Where leaf `path` of the `read`th component a lookup reads is in its storage's views: the view, and its stride and
 * offset in its elements; null for a component not in linear memory.
 */
export type LeafPlace = { readonly view: View; readonly stride: number; readonly offset: number; readonly boolean: boolean };

/** Where leaf `path` of component `id` is in its storage's views, or null for a component not in linear memory. */
const leafPlaceOf = (state: State, id: number | undefined, path: readonly (number | string)[]): LeafPlace | null => {
    const layout = id === undefined ? undefined : state.layouts[id];
    if (layout?.kind !== "linear") return null;
    const found = layout.leaves.find(item => samePath(item.path, path));
    if (found === undefined) return null;
    const bytes = bytesOf(found.view);
    return { view: found.view, stride: layout.stride / bytes, offset: found.offset / bytes, boolean: found.scalar === "boolean" };
};

const createPlainArrayLookup = (state: State, lookup: SystemLookupLists, writes: boolean) => {
    const matcher = createMatcher(state, lookup);
    const { read } = matcher;
    // A kernel's body printed from its program reads leaves through these, as the WASM does, rather than the values.
    const leaf = (index: number, path: readonly (number | string)[]): LeafPlace | null => leafPlaceOf(state, read[index], path);
    const found = Object.assign(lookupOf(matcher, read, writes), { find: matcher.find, matcher, leaf });
    return writes ? Object.assign(found, writerOf(state, read)) : found;
};

const lookupOf = (matcher: ReturnType<typeof createMatcher>, read: readonly number[], writes: boolean) => {
    return (entity: Entity): readonly unknown[] | null => {
        const row = matcher.find(entity);
        const { archetype } = matcher;
        if (row < 0 || archetype === null) return null;
        // A lookup that writes holds the row it found and its storages after its values.
        const values = new Array<unknown>(read.length + (writes ? 2 : 0));
        const { storages } = matcher;
        for (let i = 0; i < read.length; i++) {
            const storage = storages[i];
            values[i] = storage === undefined ? undefined : readCell(storage, row);
        }
        if (writes) {
            values[read.length] = row;
            values[read.length + 1] = storages;
        }
        return values;
    };
};

/**
 * A body's context: its resources, lookups, reductions and commands, each under its own key and present only
 * when declared. `bind` resolves the resources' cells for a run; `reduced[t]` holds the leaves of the fold into its
 * `t`th reduction target so far this run.
 */
export type Context = { readonly value: { up?: unknown }; readonly bind: () => void; readonly reduced: readonly Float64Array[] };

/**
 * What a context holds beyond the declaration's resources and lookups, and for lookups through indexes, the index of
 * each by name and the `lastRun` their lists compare with.
 */
type Extras = {
    readonly targets?: readonly ReductionTarget[];
    readonly commands?: Commands;
    readonly indexes?: ReadonlyMap<string, WorldIndex>;
    readonly since?: Since;
};

/** The `lastRun` of a context without one, as a sync system's: every list counts as changed. */
const never: Since = { value: -1 };

/** An object with its own prototype, so it gets its own root map, as rows do. */
const own = (): object => Object.create({});

/** Resource cells are resolved once per run: they move only at sync points. An unresolved resource throws on access. */
export const createContext = (state: State, declaration: Pick<Resolved, "lookup" | "resources" | "tables">, { targets = [], commands, indexes, since = never }: Extras = {}): Context => {
    const value: { up?: unknown } = own();
    const { tables } = declaration;
    // Each read copies the tables as they are then.
    if (tables !== undefined) {
        const read = tablesReader(state, tables);
        Object.defineProperty(value, "tables", { get: read, enumerable: true });
    }
    const { lookup, resources } = declaration;
    const names = Object.keys(lookup ?? {});
    if (names.length > 0) {
        const lookups = own();
        for (const name of names) {
            const declared = lookup?.[name] ?? {};
            const index = indexes?.get(name);
            const found = index === undefined || !("index" in declared) ? createObjectLookup(state, declared, since) : createIndexLookup(state, index, declared, since);
            Object.defineProperty(lookups, name, { value: found, enumerable: true });
        }
        Object.defineProperty(value, "lookup", { value: lookups, enumerable: true });
    }
    const writes = new Set<Key>(resources?.write);
    const keys = [...new Set<Key>([...resources?.read ?? [], ...resources?.is ?? [], ...writes])];
    const ids = keys.map(key => idOf(state, key));
    /** By key, its storage in the resource entity's archetype as of `bind`, and the entity's row there. */
    const storages: (Storage | undefined)[] = keys.map(() => undefined);
    let row = 0;
    if (keys.length > 0) {
        const values = own();
        /** By key, a typed array's view in place, while its storage's bytes and row are the ones it was made of. */
        const live: ({ readonly bytes: Uint8Array; readonly row: number; readonly array: unknown } | undefined)[] = keys.map(() => undefined);
        /** A resource's value: a typed array's view in place, which the body reads and writes; any other's copy. */
        const valueIn = (i: number, storage: Storage, at: number): unknown => {
            const { layout } = storage;
            if (layout.kind !== "linear" || layout.array === undefined) return readCell(storage, at);
            const cached = live[i];
            if (cached !== undefined && cached.bytes === storage.views.u8 && cached.row === at) return cached.array;
            const array = layout.array.live(storage.views, at);
            live[i] = { bytes: storage.views.u8, row: at, array };
            return array;
        };
        keys.forEach((key, i) => {
            Object.defineProperty(values, key, {
                get: () => {
                    const storage = storages[i];
                    if (storage !== undefined) return valueIn(i, storage, row);
                    // Throws, as for a resource not in this world.
                    const cell = resourceCell(state, key);
                    return valueIn(i, cell.storage, cell.row);
                },
                set: writes.has(key) ? (next: unknown) => {
                    let storage = storages[i];
                    let at = row;
                    if (storage === undefined) {
                        const cell = resourceCell(state, key);
                        storage = cell.storage;
                        at = cell.row;
                    }
                    writeCell(storage, at, next);
                    stampChanged(storage, at, state.tick);
                } : undefined,
                enumerable: true,
            });
        });
        Object.defineProperty(value, "resources", { value: values, enumerable: true });
    }
    // Each resource it reduces is a function folding a value into the run's accumulators, leaf by leaf.
    const reduced = targets.map(target => new Float64Array(target.leaves.length));
    if (targets.length > 0) {
        const reducers = own();
        targets.forEach((target, t) => {
            const accumulators = reduced[t];
            const { operator, leaves } = target;
            Object.defineProperty(reducers, target.key, {
                value: (contribution: unknown): void => {
                    if (accumulators === undefined) return;
                    for (let i = 0; i < leaves.length; i++) accumulators[i] = combine(operator, accumulators[i] ?? NaN, contributed(contribution, leaves[i]?.path ?? []));
                },
                enumerable: true,
            });
        });
        Object.defineProperty(value, "reduce", { value: reducers, enumerable: true });
    }
    if (commands !== undefined) Object.defineProperty(value, "commands", { value: commands, enumerable: true });
    const bind = (): void => {
        if (keys.length > 0) {
            const index = state.resourceEntity < 0 ? -1 : indexOf(state.resourceEntity);
            const archetype = index < 0 ? undefined : state.archetypes[entityArchetype(state.entities, index)];
            row = index < 0 ? 0 : entityRow(state.entities, index);
            for (let i = 0; i < keys.length; i++) storages[i] = archetype?.storageById[ids[i]];
        }
        for (let t = 0; t < targets.length; t++) reduced[t]?.fill(identityOf(targets[t].operator));
    };
    return { value, bind, reduced };
};

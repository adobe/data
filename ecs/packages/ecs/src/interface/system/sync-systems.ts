// © 2026 Adobe. MIT License. See /LICENSE for details.
import { declarationOf, kindOf, labelOf, whyUnregistered } from '../registry/names.js';
import { takeIdOfDeclaration } from '../registry/ids.js';
import { nameOf } from '../registry/items.js';
import { claimSyncSystem, syncSystemOf } from '../registry/program.js';
import { requireRegistered, threadOf } from '../registry/threads.js';
import { checkWorldWritten } from '../registry/written.js';
import { checkLookup } from '../registry/indexes.js';
import type { Property } from './property.js';
import type { ThreadOfComponent } from '../component/value.js';
import type { ThreadOfResource } from '../resource/value.js';
import type { Resource } from '../resource/resource.js';
import type { Component } from '../component/component.js';
import type { Elsewhere, OneThread, ThreadedBy, ThreadsOf } from './threads.js';
import type { ChangeSet, Context, Row, Watched, WatchedResources, WatchListed } from './sync-system-body.js';
import type { ChangesDeclaration, Declaration, SyncSystemValue } from './sync-system-declaration.js';
import type { ChangesSystem, EnteredSystem, ExitedSystem, Resolved, ResolvedChanges } from './sync-system.js';
import { accessOf, compact, lookupsLists, resourceUses, type Access } from './resolve.js';
import { requiredBy } from '../query/declaration.js';
import { archetypeQueryIn, queryIn } from '../query/create.js';
import type { QueryChecks } from '../query/required.js';
import type { System } from './system.js';
import type { Known } from './known.js';

/**
 * An exited system on another thread than the world's runs there after the sync point, which doesn't wait for it: it
 * looks up nothing, and, which its constructor checks, writes no resources.
 */
type Remote<D> = true extends Elsewhere<ThreadsOf<D>>
    ? ([keyof Property<D, "lookup">] extends [never] ? {} : { readonly "error: an exited system on another thread than the world's looks up nothing": true })
    : {};

/** A changes system runs on the world's thread, in the sync point: it watches and reads no other thread's objects. */
type OnWorld<D extends ChangesDeclaration> = true extends Elsewhere<ThreadsOf<D> | ThreadOfComponent<Extract<WatchListed<D, "components">, Component.Key>> | ThreadOfResource<Extract<WatchListed<D, "resources">, Resource.Key>>>
    ? { readonly "error: a changes system watches and reads only the world's thread's objects": true }
    : {};

type Key = symbol;

/** An entered system runs on the world's thread, after the sync point: it reads no other thread's objects. */
type EnteredOnWorld<D> = true extends Elsewhere<ThreadsOf<D>>
    ? { readonly "error: an entered system reads only the world's thread's objects; joined threads don't run entered systems yet": true }
    : {};

/** What its body reads of its row and lookups, and reads and writes of resources, is inferred. */
type Inferred = { readonly resources?: never; readonly read?: never; readonly write?: never; readonly has?: never };

/** What every sync system's declaration holds as the world takes it: its lookups' and resources' lists from what the build inferred. */
const resolveShared = (what: string, declared: Declaration | ChangesDeclaration, access: Access) => {
    const uses = resourceUses(what, access, undefined);
    if (uses.reduce.length > 0) throw new Error(`${what} reduces into resources; only systems contribute to a reduction.`);
    const lookup = lookupsLists(what, declared.lookup, access);
    return {
        ...lookup === undefined ? {} : { lookup },
        resources: compact({ read: uses.read, write: uses.write }),
        ...declared.before === undefined ? {} : { before: declared.before },
        ...declared.after === undefined ? {} : { after: declared.after },
    };
};

/**
 * An exited or entered system's row lists: what its body reads, the rest of what it requires only required, and its
 * `where`. Throws for a body writing its row, which is read-only, or a `where` matching rows.
 */
const componentReads = (what: string, declared: Declaration, access: Access, readOnly: string): Resolved["components"] => {
    const query = archetypeQueryIn(what, declared) ?? queryIn(what, {});
    const required = requiredBy(query);
    const written = access.components?.write[0];
    if (written !== undefined) throw new Error(`${what} writes "${labelOf(written)}" of its row, which is read-only: ${readOnly}`);
    // Optional components are read where the entity has them, and never decide a match.
    const optional = (declared.optional ?? []).filter(key => !required.includes(key));
    const read = access.components?.read ?? [...required, ...optional];
    const where = Object.getOwnPropertySymbols(query.where).length === 0 ? undefined : query.where;
    return { ...compact({ read, has: required.filter(key => !read.includes(key)), optional, not: query.not }), ...where === undefined ? {} : { where } };
};

/** Throws if a resource is in both `read` and `write`, or a reduced one is written. */
const checkResources = (what: string, resources: { readonly read?: readonly Key[]; readonly write?: readonly Key[] } | undefined): void => {
    const writes = new Set(resources?.write);
    const both = (resources?.read ?? []).find(key => writes.has(key));
    if (both !== undefined) throw new Error(`${what} lists "${labelOf(both)}" in both resources read and write; write already makes it readable.`);
    checkWorldWritten(what, resources?.write);
    for (const key of writes) {
        if (declarationOf(key)?.reduce !== undefined) throw new Error(`${what} writes "${labelOf(key)}", which is reduced; only its contributors' fold sets it.`);
    }
};

/** Throws for `before` or `after` naming what isn't a sync system: only those run in sync points. */
const checkOrdered = (what: string, declaration: { readonly before?: readonly SyncSystemValue[]; readonly after?: readonly SyncSystemValue[] }): void => {
    for (const other of [...declaration.before ?? [], ...declaration.after ?? []]) {
        if (syncSystemOf(other) === undefined) throw new Error(`${what} is ordered with "${String(other.name)}", which isn't a changes, exited or entered system; those are ordered only with each other.`);
    }
};

/**
 * Declares an exited system and returns it; nothing runs. Added to a world, from its next sync point on it runs for
 * each entity that stops matching its query, inside the sync point, before it applies; and once removed, or the
 * world disposed, for each entity it still matches. It runs on the thread its object components and resources live
 * on: on another than the world's, after the sync point, issuing no commands. `run` doesn't take it. Throws if it
 * names a component or resource that isn't registered as one, lists a resource in both `read` and `write`, writes a
 * reduced one, uses object values of different threads, writes resources or looks up entities on another thread than
 * the world's, or is ordered with what isn't a changes, exited or entered system.
 */
export const exited = <const D extends Declaration>(
    declared: D & Inferred & Known<D, Declaration> & QueryChecks<D, "archetype"> & OneThread<ThreadsOf<D>, ThreadedBy<D>> & Remote<D>,
    body: (row: Row<D>, context: Context<D>) => void,
): System<never> => {
    const id = takeIdOfDeclaration(declared);
    const name = nameOf(declared, id, "system");
    const what = `Exited system "${name}"`;
    const access = accessOf(what, declared);
    const declaration: Resolved = {
        ...resolveShared(what, declared, access),
        components: componentReads(what, declared, access, "it holds the values from before the entity stopped matching."),
    };
    const syncSystem: ExitedSystem = { kind: "exited", name, declaration, body };
    checkResources(what, declaration.resources);
    const thread = threadOf(declaration, "Exited system", name);
    if (thread !== null && thread !== "world") {
        const elsewhere = `one on another thread than the world's runs after the sync point, so it`;
        if ((declaration.resources?.write?.length ?? 0) > 0) throw new Error(`${what} runs on thread "${thread}" and writes resources; ${elsewhere} writes none.`);
        if (Object.keys(declaration.lookup ?? {}).length > 0) throw new Error(`${what} runs on thread "${thread}" and looks up other entities; ${elsewhere} looks up none.`);
    }
    checkOrdered(what, declaration);
    checkMatched("Exited system", name, declaration);
    return claimSyncSystem(syncSystem, id);
};

/** Throws for a component of an exited or entered system's query or lookups that isn't registered, or a lookup that can't be used. */
const checkMatched = (what: "Exited system" | "Entered system", name: string, declaration: Resolved): void => {
    requireRegistered(what, name, "component", declaration.components.has);
    requireRegistered(what, name, "component", declaration.components.not);
    for (const lookupName in declaration.lookup) {
        checkLookup(what, name, lookupName, declaration.lookup[lookupName]);
        const lookup = declaration.lookup[lookupName];
        requireRegistered(what, name, "component", "has" in lookup ? lookup.has : undefined);
        requireRegistered(what, name, "component", "not" in lookup ? lookup.not : undefined);
    }
};

/**
 * Declares an entered system and returns it; nothing runs. Added to a world, it runs once for each entity it already
 * matches, at the next sync point, and from then on for each entity that starts matching its query at a sync point,
 * spawned or moved into a match, and is alive after it, once the sync point applied, reading the row as it is then.
 * Its commands apply at the next sync point. It runs on the world's thread. `run` doesn't take it. Throws as `exited`
 * does, and for one reading objects on another thread than the world's.
 */
export const entered = <const D extends Declaration>(
    declared: D & Inferred & Known<D, Declaration> & QueryChecks<D, "archetype"> & OneThread<ThreadsOf<D>, ThreadedBy<D>> & EnteredOnWorld<D>,
    body: (row: Row<D>, context: Context<D>) => void,
): System<never> => {
    const id = takeIdOfDeclaration(declared);
    const name = nameOf(declared, id, "system");
    const what = `Entered system "${name}"`;
    const access = accessOf(what, declared);
    const declaration: Resolved = {
        ...resolveShared(what, declared, access),
        components: componentReads(what, declared, access, "write it with commands, which apply at the next sync point."),
    };
    const syncSystem: EnteredSystem = { kind: "entered", name, declaration, body };
    checkResources(what, declaration.resources);
    const thread = threadOf(declaration, "Entered system", name);
    if (thread !== null && thread !== "world") throw new Error(`${what} reads objects on thread "${thread}"; an entered system runs on the world's thread, and joined threads don't run entered systems yet.`);
    checkOrdered(what, declaration);
    checkMatched("Entered system", name, declaration);
    return claimSyncSystem(syncSystem, id);
};

const isList = (watch: NonNullable<ChangesDeclaration["watch"]>): watch is Extract<ChangesDeclaration["watch"], readonly unknown[]> => Array.isArray(watch);

/** What a changes system watches, sorted by kind. Throws for a key that's neither of the kinds it's listed as. */
const watchOf = (what: string, watch: ChangesDeclaration["watch"]): ResolvedChanges["watch"] => {
    const components: symbol[] = [];
    const componentTraits: symbol[] = [];
    const resources: symbol[] = [];
    const resourceTraits: symbol[] = [];
    const sort = (key: unknown, kinds: readonly ("component" | "resource")[]): void => {
        const kind = kindOf(key);
        if (typeof key !== "symbol" || kind === undefined || (kind !== "trait" && !kinds.includes(kind))) {
            const among = kinds.length === 2 ? "" : ` among its ${kinds[0]}s`;
            throw new Error(`${what} watches "${labelOf(key)}"${among}, which isn't a registered ${kinds.length === 2 ? "component, resource" : kinds[0]} or trait: ${whyUnregistered(key)}.`);
        }
        if (kind === "trait") {
            if (kinds.includes("component")) componentTraits.push(key);
            if (kinds.includes("resource")) resourceTraits.push(key);
            return;
        }
        (kind === "component" ? components : resources).push(key);
    };
    if (watch === undefined) return { components: true, componentTraits, resources, resourceTraits };
    if (isList(watch)) {
        for (const key of watch) sort(key, ["component", "resource"]);
        return { components, componentTraits, resources, resourceTraits };
    }
    const every = watch.components === true;
    if (!every) for (const key of watch.components) sort(key, ["component"]);
    for (const key of watch.resources) sort(key, ["resource"]);
    return { components: every ? true : components, componentTraits: every ? [] : componentTraits, resources, resourceTraits };
};

/**
 * Declares a changes system and returns it; nothing runs. Added to a world, from its next sync point on it runs in
 * each sync point, before it applies, with its structural changes to the components it watches, the resources it
 * watches written since its last one, and the components it watches written through rows since then. A row write of a
 * watched component makes a sync point due, so a run writing only that still reports it. It runs on the world's
 * thread. `run` doesn't take it. Throws if it names a resource or looked-up component that isn't registered, lists a
 * resource in both `read` and `write`, writes a reduced one, is ordered with what isn't a changes, exited or entered
 * system, watches a key that's neither a component, resource nor trait of the kind it's listed as, or watches or reads
 * another thread's values.
 */
export const changes = <const D extends ChangesDeclaration>(
    declared: D & Inferred & OnWorld<D>,
    body: (changes: ChangeSet<Watched<D>, WatchedResources<D>>, context: Context<D>) => void,
): System<never> => {
    const id = takeIdOfDeclaration(declared);
    const name = nameOf(declared, id, "system");
    const what = `Changes system "${name}"`;
    const declaration: ResolvedChanges = { ...resolveShared(what, declared, accessOf(what, declared)), watch: watchOf(what, declared.watch) };
    const syncSystem: ChangesSystem = { kind: "changes", name, declaration, body };
    checkResources(what, declaration.resources);
    requireRegistered("Changes system", name, "resource", declaration.resources?.read);
    requireRegistered("Changes system", name, "resource", declaration.resources?.write);
    for (const lookupName in declaration.lookup) {
        const lookup = declaration.lookup[lookupName];
        checkLookup("Changes system", name, lookupName, lookup);
        for (const keys of [lookup.read, "has" in lookup ? lookup.has : undefined, "not" in lookup ? lookup.not : undefined]) requireRegistered("Changes system", name, "component", keys);
    }
    const { watch } = declaration;
    const read = [...declaration.resources?.read ?? [], ...watch.resources];
    const thread = threadOf({ components: { read: watch.components === true ? [] : watch.components }, resources: { ...declaration.resources, read }, lookup: declaration.lookup }, "Changes system", name);
    if (thread !== null && thread !== "world") throw new Error(`${what} watches or reads values on thread "${thread}"; a changes system runs on the world's thread, in the sync point.`);
    checkOrdered(what, declaration);
    return claimSyncSystem(syncSystem, id);
};

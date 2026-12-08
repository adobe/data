// © 2026 Adobe. MIT License. See /LICENSE for details.
import { takeAccessOf } from '../registry/ids.js';
import { indexDefinitionOf } from '../registry/indexes.js';
import { declarationOf, firstKeyOf, labelOf } from '../registry/names.js';
import { requiredBy, type Created } from '../query/declaration.js';
import { archetypeQueryIn } from '../query/create.js';
import { isString, isStruct, isTypedArray } from '../registry/schemas.js';
import type { CommandLists, ComponentAccess, ComponentLists, Lookup, SystemLookup, SystemLookupLists } from './access.js';

type Key = symbol;

/** What a body reads and writes of a group of keys, and those it changes inside their values, read as well. */
type Used = { readonly read: readonly Key[]; readonly write: readonly Key[]; readonly mutate?: readonly Key[] };

/**
 * What the build infers a body uses, which the plugin gives the declaration or body a constructor is called with: what
 * it reads and writes of its row, and of resources with what it reduces into; what it reads of each lookup's rows,
 * and of its parent's values with `up`. Each is null where the build couldn't follow the body's uses, and `at` names
 * where the body is, for errors.
 */
export type Access = {
    readonly components: Used | null;
    readonly resources: (Used & { readonly reduce: readonly Key[] }) | null;
    readonly lookup: { readonly [name: string]: readonly Key[] | null } | null;
    readonly up: readonly Key[] | null;
    /** The resources the predicates of its declaration's `filter` read; absent without predicates. */
    readonly where?: readonly Key[] | null;
    /**
     * What its commands name, keys or lists of them, by kind, and whether it despawns, or a function giving that; absent
     * where no build said.
     */
    readonly commands?: unknown;
    readonly at: string;
};

type Named = readonly (Key | readonly Key[])[];
type Commanded = { readonly spawn: Named; readonly add: Named; readonly remove: Named; readonly despawn: boolean };

const isKeys = (value: unknown): value is readonly Key[] => Array.isArray(value) && value.every(key => typeof key === "symbol");

const isNamed = (value: unknown): value is Named => Array.isArray(value) && value.every(item => typeof item === "symbol" || isKeys(item));

/** A binding a command named that holds neither a key nor a list of them isn't followed. */
const isCommanded = (value: unknown): value is Commanded => typeof value === "object" && value !== null
    && isNamed(Reflect.get(value, "spawn")) && isNamed(Reflect.get(value, "add")) && isNamed(Reflect.get(value, "remove"))
    && typeof Reflect.get(value, "despawn") === "boolean";

const isUsed = (value: unknown): value is Used => typeof value === "object" && value !== null
    && isKeys(Reflect.get(value, "read")) && isKeys(Reflect.get(value, "write"))
    && (Reflect.get(value, "mutate") === undefined || isKeys(Reflect.get(value, "mutate")));

const isAccess = (value: unknown): value is Access => {
    if (typeof value !== "object" || value === null) return false;
    const components: unknown = Reflect.get(value, "components");
    const resources: unknown = Reflect.get(value, "resources");
    const lookup: unknown = Reflect.get(value, "lookup");
    const up: unknown = Reflect.get(value, "up");
    return (components === null || isUsed(components))
        && (resources === null || (isUsed(resources) && isKeys(Reflect.get(resources, "reduce"))))
        && (lookup === null || (typeof lookup === "object" && Object.values(lookup).every(reads => reads === null || isKeys(reads))))
        && (up === null || isKeys(up)) && typeof Reflect.get(value, "at") === "string"
        && (Reflect.get(value, "where") === undefined || Reflect.get(value, "where") === null || isKeys(Reflect.get(value, "where")));
};

/**
 * What the build inferred the body a constructor is called with uses: given to its declaration, or for a system
 * declaring nothing to its body. Throws when there's none, as when a module isn't built with the plugin.
 */
export const accessOf = (what: string, made: object): Access => {
    const access = takeAccessOf(made);
    if (!isAccess(access)) throw new Error(`${what} has no access the build inferred from its body: the build reads what a body uses where the constructor is called with its declaration written in place, as an object literal, and its body as a function, in a module built with Compiler.plugin().`);
    return access;
};

/**
 * Throws for a body changing something inside a data value, a struct or a string, which a row or the resources give
 * as a copy and take only whole, so the change would be lost. An object, changed in place, is read.
 */
const checkChanges = (what: string, access: Access): void => {
    for (const [group, keys] of [["its row's", access.components?.mutate], ["resources'", access.resources?.mutate]] as const) {
        for (const key of keys ?? []) {
            const type = declarationOf(key)?.type;
            if (type !== undefined && (isStruct(type) || isString(type))) {
                throw new Error(`${what}'s body (${access.at}) changes something inside ${group} "${labelOf(key)}", a value given as a copy and taken only whole: assign it a new value instead.`);
            }
        }
    }
};

/** Throws for a group the build couldn't follow, naming what the body did instead. */
const followed = <T>(what: string, used: T | null, group: string, access: Access): T => {
    if (used !== null) return used;
    throw new Error(`${what}'s body (${access.at}) uses ${group} in a way the build can't follow, so it can't tell what it reads and writes of them: index them by key directly, or destructure them by key, rather than passing them on, aliasing or spreading them.`);
};

const without = (keys: readonly Key[], ...others: (readonly Key[] | undefined)[]): Key[] =>
    keys.filter(key => others.every(other => !other?.includes(key)));

/** `lists` without its empty lists. */
export const compact = <T extends object>(lists: T): T => {
    const result: { [name: string]: unknown } = {};
    for (const [name, value] of Object.entries(lists)) if (value !== undefined && !(Array.isArray(value) && value.length === 0)) result[name] = value;
    // Every field is one of `lists`', with its own value.
    return result as T;
};

/** A declaration's `where` and its `filter`, by shared component, or undefined without either. */
const whereOf = (what: string, query: Created | undefined, filter: { readonly [key: symbol]: unknown } | undefined): { readonly [key: symbol]: unknown } | undefined => {
    const values = query === undefined ? [] : Object.getOwnPropertySymbols(query.where);
    const predicates = filter === undefined ? [] : Object.getOwnPropertySymbols(filter);
    if (filter === undefined || predicates.length === 0) return values.length === 0 ? undefined : query?.where;
    if (values.length === 0) return filter;
    const where: { [key: symbol]: unknown } = { ...query?.where };
    for (const key of predicates) {
        if (values.some(other => firstKeyOf(other) === firstKeyOf(key))) throw new Error(`${what} names "${labelOf(key)}" in both its where and its filter; give one of them.`);
        where[key] = filter[key];
    }
    return where;
};

/**
 * A row's lists: what the body reads and writes of its members, the others only required. Without the body's uses,
 * conservatively every member is written but references and shared components, which change only through commands,
 * or read where it only reads.
 */
export const componentLists = (what: string, components: ComponentAccess, used: Used | null, reading: boolean, whereReads: readonly Key[] = []): ComponentLists => {
    const query = archetypeQueryIn(what, components);
    // A row holds what its query requires, its added and changed filters name, and its optional components where an
    // entity has them.
    const members = [...new Set([...requiredBy(query), ...components.added ?? [], ...components.changed ?? []])];
    // Its filter names shared components it requires, as `with` does.
    const where = whereOf(what, query, components.filter);
    const filtered = components.filter === undefined ? [] : Object.getOwnPropertySymbols(components.filter).filter(key => !members.includes(key));
    const optional = without(components.optional ?? [], members);
    const held = [...members, ...optional];
    const write = used === null
        ? reading ? [] : held.filter(key => declarationOf(key)?.reference === undefined && declarationOf(key)?.shared !== true)
        : used.write;
    const read = used === null ? without(held, write) : without(used.read, write);
    const has = [...without(members, read, write), ...without(filtered, read, write)];
    return compact({ read, write, has, optional, not: query?.not, added: components.added, changed: components.changed, where, whereReads, whole: components.whole });
};

/**
 * A lookup's lists: what the body reads of its rows, the rest of what its query requires only required. Without the
 * body's uses, conservatively everything its rows hold is read: what its query requires, or every component its index
 * holds.
 */
export const lookupLists = (what: string, lookup: SystemLookup | Lookup, reads: readonly Key[] | null): SystemLookupLists => {
    if (lookup.index !== undefined) {
        if ((Reflect.get(lookup, "write") ?? []).length > 0) throw new Error(`${what} goes through an index, whose rows are read-only: write what an index lookup finds through a lookup by entity.`);
        const index = indexDefinitionOf(lookup.index)?.declaration;
        // A key may be listed in `with` too; each is read once.
        const read = reads ?? [...new Set([...index?.key ?? [], ...index?.components?.has ?? []])];
        const { changed } = lookup;
        return changed === true ? { index: lookup.index, read, changed } : compact({ index: lookup.index, read, changed });
    }
    const query = archetypeQueryIn(what, lookup);
    // What it writes, each required, is read too: its row holds it.
    const write = "write" in lookup ? lookup.write ?? [] : [];
    const required = [...new Set([...requiredBy(query), ...write])];
    // Its optional components are read where an entity has them and never required.
    const optional = without(lookup.optional ?? [], required);
    const read = reads === null ? [...required, ...optional] : [...new Set([...reads, ...write])];
    const lists = compact({ read, write, has: without(required, read), optional, not: query?.not, changed: lookup.changed });
    return query === undefined || Object.getOwnPropertySymbols(query.where).length === 0 ? lists : { ...lists, where: query.where };
};

/** Each lookup's lists, by name. */
export const lookupsLists = <L extends SystemLookup | Lookup>(what: string, lookups: { readonly [name: string]: L } | undefined, access: Access): { readonly [name: string]: SystemLookupLists } | undefined => {
    if (lookups === undefined) return undefined;
    const lists: { [name: string]: SystemLookupLists } = {};
    for (const name in lookups) {
        const lookup = lookups[name];
        // A lookup whose rows the build didn't follow is null; one it saw unused has no entry.
        const reads = access.lookup === null ? null : name in access.lookup ? access.lookup[name] ?? null : [];
        if (lookup !== undefined) lists[name] = lookupLists(`${what}'s lookup "${name}"`, lookup, reads);
    }
    return lists;
};

/** Whether a key is a typed array resource's, whose elements a body writes in place. */
const isTypedArrayKey = (key: Key): boolean => {
    const type = declarationOf(key)?.type;
    return type !== undefined && isTypedArray(type);
};

/**
 * What a body reads, writes and reduces into of resources, conditions in `is` read already: a typed array it changes
 * in place, written. A read of what it reduces into stays, for registration to reject.
 */
export const resourceUses = (what: string, access: Access, is: readonly Key[] | undefined): { readonly read: Key[]; readonly write: readonly Key[]; readonly reduce: readonly Key[] } => {
    checkChanges(what, access);
    const used = followed(what, access.resources, "its resources", access);
    const write = [...new Set([...used.write, ...(used.mutate ?? []).filter(isTypedArrayKey)])];
    return { read: without(used.read, write, is), write, reduce: used.reduce };
};

/**
 * The resources a declaration's `filter` predicates read: none without predicates; throws when the build couldn't
 * follow them, since the world couldn't tell when to evaluate them again.
 */
export const whereReadsOf = (what: string, components: ComponentAccess | undefined, access: Access): readonly Key[] => {
    const filter = components?.filter;
    if (filter === undefined || Object.getOwnPropertySymbols(filter).length === 0) return [];
    const reads = access.where;
    if (reads === undefined || reads === null) throw new Error(`${what}'s filter predicates (${access.at}) read resources in a way the build can't follow, so it can't tell when to evaluate them again: index them by key directly, or destructure them by key, in a predicate written in place in a module built with Compiler.plugin().`);
    return reads;
};

/**
 * What a body's commands name, as the world takes it, read at the first call and kept: null where the build couldn't
 * follow them, nothing for none. The build gives them as a function, so a list declared below the system is read once
 * its module has loaded; one still uninitialized then, as an import cycle leaves it, throws naming it.
 */
export const commandListsOf = (what: string, access: Access): (() => CommandLists | null | undefined) => {
    let read = false;
    let lists: CommandLists | null | undefined;
    return () => {
        if (!read) {
            lists = listsOf(what, access.commands);
            read = true;
        }
        return lists;
    };
};

/** The command lists of a system whose body issues none. */
export const noCommands = (): undefined => undefined;

const listsOf = (what: string, given: unknown): CommandLists | null | undefined => {
    const commands = typeof given === "function" ? evaluated(what, () => Reflect.apply(given, undefined, [])) : given;
    if (commands === undefined) return undefined;
    if (!isCommanded(commands)) return null;
    if (!commands.despawn && commands.spawn.length + commands.add.length + commands.remove.length === 0) return undefined;
    const flat = (named: Named): Key[] => [...new Set(named.flat())];
    const lists = compact({ spawn: flat(commands.spawn), add: flat(commands.add), remove: flat(commands.remove), despawn: commands.despawn ? true as const : undefined });
    return Object.keys(lists).length === 0 ? undefined : lists;
};

/** What the build's function of a body's commands gives. */
const evaluated = (what: string, commands: () => unknown): unknown => {
    try {
        return commands();
    } catch (error) {
        if (!(error instanceof ReferenceError)) throw error;
        // Engines quote the binding in the message: "Cannot access 'standard' before initialization", or "can't access
        // lexical declaration 'standard' before initialization".
        const binding = /'([A-Za-z_$][\w$]*)'/.exec(error.message)?.[1];
        throw new Error(`${what} names ${binding === undefined ? "a declaration" : `"${binding}"`} in its commands before it's initialized: declare it above the system.`, { cause: error });
    }
};

/** What a body reads of its parent's values. */
export const upReads = (what: string, access: Access): readonly Key[] => followed(what, access.up, "its parent's values", access);

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Shared } from '../component/value.js';
import { threadOfDeclaration } from '../registry/declarations.js';
import { takeIdOfDeclaration } from '../registry/ids.js';
import { addIndex } from '../registry/indexes.js';
import { nameOf } from '../registry/items.js';
import { layoutOf } from '../registry/layout.js';
import { declarationOf, firstKeyOf, kindOf, labelOf, whyUnregistered } from '../registry/names.js';
import type { Schema } from '../schema/schema.js';
import type { Known } from '../system/known.js';
import { queryIn } from '../query/create.js';
import type { QueryChecks, WhereKeysOf } from '../query/required.js';
import type { Created } from './created.js';
import type { Declaration } from './declaration.js';
import type { Index } from './index-type.js';

/** The components declaration `D` excludes, when they're known. */
type Excluded<D> = D extends { readonly not: infer L extends readonly Component.Key[] } ? readonly Component.Key[] extends L ? never : L[number] : never;

/**
 * `not` excludes no key part nor what `with` requires, and `where` names nothing. An index without a key isn't unique.
 * A key part is a value each entity holds, never a shared component's, which systems keep to with their `where` or a
 * `filter`.
 */
type Validate<D extends Declaration> =
    ([Excluded<D> & D["key"][number]] extends [never] ? unknown : { readonly not: { readonly "error: an index's not excludes none of its key parts": Excluded<D> & D["key"][number] } })
    & QueryChecks<D, "row">
    & ([WhereKeysOf<D>] extends [never] ? unknown : { readonly where: { readonly "error: an index takes no where: filter its lookups' rows instead": true } })
    & Known<D, Declaration>
    & (D["key"] extends readonly [] ? { readonly unique?: false } : unknown)
    & ([D["key"][number] & Shared] extends [never] ? unknown : { readonly key: { readonly "error: a key part is a value each entity holds, never a shared component's": D["key"][number] & Shared } });

/** Whether a schema's values have an order: numbers, booleans, entities and fixed-length tuples of them, and strings. */
const ordered = (schema: Schema): boolean => {
    if ("type" in schema && schema.type === "string") return true;
    const layout = layoutOf(schema);
    return layout.kind === "linear" && layout.leaves.every(leaf => leaf.path.every(step => typeof step === "number"));
};

/** Whether a schema's values are sets or maps, which a key part can't be yet. */
const collection = (schema: Schema): boolean => "type" in schema && (schema.type === "set" || schema.type === "map");

/**
 * Declares an index over components' values and returns it; nothing is built until a world's system or sync system uses
 * it. It holds the entities with every key part and every component in `with`, and none in `not`, keyed by the values
 * of `key`, compared part by part: numbers and tuples by value, an entity with its generation, so a stale one finds
 * nothing. With an empty key it holds those entities, every entity but the resource entity without `with` and `not`, and its lookup takes no key and gives them all, in entity order.
 * - `sorted`: keeps key order, numbers numerically, NaN last, booleans false first, strings by code point, tuples
 *   element by element, then entity order, so a lookup takes a prefix of the key whose last part may be a comparison.
 * - `unique`: at most one entity per key: a lookup by a whole key returns its row or null. When two entities share a
 *   key, the one with the lower entity index is kept, and the index fails the run or tick that found them.
 *
 * Throws if a key part isn't a registered component of data, is listed twice, is a set or map or shared, a sorted part has no
 * order, its object parts live on different threads, or on another than the world's beside a string, which the world
 * keeps its keys of, it's unique without a key, its `where` names a component, or its `not` names a key part or what it
 * requires.
 */
export const create = <const D extends Declaration>(declaration: D & Validate<D>): Index<D> => {
    const id = takeIdOfDeclaration(declaration);
    const name = nameOf(declaration, id, "index");
    const fail = (message: string): never => { throw new Error(`Index "${name}" ${message}.`); };
    const { key, sorted } = declaration;
    const query = declaration.with === undefined && declaration.not === undefined && declaration.where === undefined ? undefined : queryIn(`Index "${name}"`, declaration);
    if (query !== undefined && Object.getOwnPropertySymbols(query.where).length > 0) fail("has a where, which an index can't take: filter its lookups' rows instead");
    const components = query === undefined || query.with.length + query.not.length === 0 ? undefined : { has: query.with, not: query.not };
    if (!Array.isArray(key)) fail("needs a key: a list of components");
    if (key.length === 0 && declaration.unique === true) fail("is unique without a key: it holds at most one entity per key");
    const threads = new Set<string>();
    const parts = new Set<symbol>();
    for (const part of key) {
        const found = declarationOf(part);
        const type = found?.type;
        if (kindOf(part) !== "component" || type === undefined) fail(`has key part "${labelOf(part)}", which isn't a registered component of data: ${whyUnregistered(part)}`);
        else {
            if (parts.has(firstKeyOf(part))) fail(`lists key part "${labelOf(part)}" twice`);
            parts.add(firstKeyOf(part));
            if (collection(type)) fail(`has key part "${labelOf(part)}", a set or map, which a key part can't be yet`);
            if (found?.shared === true) fail(`has key part "${labelOf(part)}", a shared component, which a key part can't be: a key part is a value each entity holds`);
            if (sorted === true && !ordered(type)) fail(`is sorted by "${labelOf(part)}", whose values have no order: a sorted part is a number, boolean, entity, string or fixed-length tuple of them`);
            // The world's thread keeps keys of strings, so they hold the index there with its objects.
            const thread = found === undefined ? null : threadOfDeclaration(found) ?? (layoutOf(type).kind === "string" ? "world" : null);
            if (thread !== null) threads.add(thread);
        }
    }
    if (threads.size > 1) fail(`has key parts on threads ${[...threads].map(thread => `"${thread}"`).join(" and ")}; its object parts live on one thread, the world's beside a string`);
    const held = new Set<symbol>(parts);
    for (const component of components?.has ?? []) {
        if (kindOf(component) !== "component") fail(`has "${labelOf(component)}", which isn't a registered component: ${whyUnregistered(component)}`);
        held.add(firstKeyOf(component));
    }
    for (const component of components?.not ?? []) {
        if (kindOf(component) !== "component") fail(`excludes "${labelOf(component)}", which isn't a registered component: ${whyUnregistered(component)}`);
        if (held.has(firstKeyOf(component))) fail(`excludes "${labelOf(component)}", which it holds by`);
    }
    const index: Created = { kind: "index", name, declaration: { ...declaration, ...components === undefined ? {} : { components } } };
    return addIndex(index, id);
};

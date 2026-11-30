// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import { declarationOf, firstKeyOf, kindOf, labelOf, whyUnregistered } from '../registry/names.js';
import { matchesSchema } from '../registry/schemas.js';
import type { Schema } from '../schema/schema.js';
import type { Created, Declaration } from './declaration.js';
import type { Query, RowQuery } from './query-type.js';
import { comparisonOperators, type Archetypal } from './where.js';

/** The `where` of declaration `D`, or none. */
export type WhereOf<D> = D extends { readonly where: infer M } ? M : {};

/** The keys of list `L` of declaration `D`, or none. */
type Listed<D, L extends "with" | "not"> = D extends { readonly [P in L]: readonly (infer K)[] } ? K : never;

/** `not` excludes what the query requires: its `with` and what its `where` names. */
type Validate<D extends Declaration> = {
    readonly not?: readonly Exclude<Component.Key, Listed<D, "with"> | keyof WhereOf<D>>[];
};

/** A query of declaration `D`: an archetype query when its `where` gives only shared components whole values. */
export type Of<D> = Archetypal<WhereOf<D>> extends true ? Query<D> : RowQuery<D>;

const isScalar = (schema: Schema): boolean => {
    if ("const" in schema) return typeof schema.const !== "object" || schema.const === null;
    if ("anyOf" in schema) return schema.anyOf.every(isScalar);
    if ("allOf" in schema) return schema.allOf.length > 0 && schema.allOf.every(isScalar);
    return schema.type === "number" || schema.type === "integer" || schema.type === "string" || schema.type === "boolean";
};

const isComparison = (value: object): boolean => {
    const fields = Object.keys(value);
    return fields.length > 0 && fields.every(field => comparisonOperators.some(operator => operator === field));
};

/**
 * Whether `value` matches values of `schema` in a row query: a value of it; for a scalar, a comparison of them; for a
 * struct or tuple, matches of some of its members.
 */
export const isRowMatching = (schema: Schema, value: unknown): boolean => {
    if (typeof value === "function") return false;
    if (matchesSchema(schema, value)) return true;
    if (typeof value !== "object" || value === null) return false;
    if (isScalar(schema)) return !Array.isArray(value) && isComparison(value) && Object.values(value).every(operand => matchesSchema(schema, operand));
    if ("type" in schema && schema.type === "object") {
        return !Array.isArray(value) && Object.entries(value).every(([field, item]) => {
            const member = schema.properties[field];
            return member !== undefined && isRowMatching(member, item);
        });
    }
    if ("type" in schema && schema.type === "array") {
        const length = schema.maxItems ?? Infinity;
        return Object.entries(value).every(([field, item]) => {
            const index = Number(field);
            return Number.isInteger(index) && index >= 0 && index < length && isRowMatching(schema.items, item);
        });
    }
    return false;
};

/** Whether a `where` gives only shared components whole values, after its keys and values are checked. */
export const isArchetypal = (where: { readonly [key: symbol]: unknown }): boolean => {
    for (const key of Object.getOwnPropertySymbols(where)) {
        const found = declarationOf(key);
        if (found?.shared !== true) return false;
        if (found.type !== undefined && !matchesSchema(found.type, Reflect.get(where, key))) return false;
    }
    return true;
};

const noKeys: readonly symbol[] = [];

/** A copy of a `where` value: arrays and plain objects copied member by member, anything else as it is. */
const copyOf = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(copyOf);
    if (typeof value !== "object" || value === null) return value;
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;
    const copy: { [field: string]: unknown } = {};
    for (const field of Object.keys(value)) copy[field] = copyOf(Reflect.get(value, field));
    return copy;
};

/** A copy of a declaration's `where`, by its components' keys. */
const whereCopy = (where: { readonly [key: symbol]: unknown } | undefined): { readonly [key: symbol]: unknown } => {
    const copy: { [key: symbol]: unknown } = {};
    if (where !== undefined) for (const key of Object.getOwnPropertySymbols(where)) copy[key] = copyOf(Reflect.get(where, key));
    return copy;
};

/** Throws, as `Query.create` does, for keys that aren't registered components, or a key both required and in `not`. */
export const checkQuery = (subject: string, query: Omit<Created, "kind">): void => {
    const fail = (message: string): never => { throw new Error(`${subject} ${message}.`); };
    const required = new Set<symbol>();
    for (const key of query.with) {
        if (kindOf(key) !== "component") fail(`has "${labelOf(key)}", which isn't a registered component: ${whyUnregistered(key)}`);
        required.add(firstKeyOf(key));
    }
    for (const key of Object.getOwnPropertySymbols(query.where)) {
        const found = declarationOf(key);
        if (kindOf(key) !== "component" || found === undefined) fail(`filters by "${labelOf(key)}", which isn't a registered component: ${whyUnregistered(key)}`);
        const value: unknown = Reflect.get(query.where, key);
        if (typeof value === "function") fail(`gives "${labelOf(key)}" a predicate; where takes values, comparisons and partial structs`);
        if (found?.type !== undefined && !isRowMatching(found.type, value)) fail(`gives "${labelOf(key)}" ${labelOf(value)}, which isn't one of its type's values, a comparison of them or a part of one`);
        required.add(firstKeyOf(key));
    }
    for (const key of query.not) {
        if (kindOf(key) !== "component") fail(`excludes "${labelOf(key)}", which isn't a registered component: ${whyUnregistered(key)}`);
        if (required.has(firstKeyOf(key))) fail(`excludes "${labelOf(key)}", which it requires`);
    }
};

/**
 * Declares a query and returns it: the entities with every component in `with` and every one `where` names, none in
 * `not`, and each value `where` names matching it. A `where` value is a value of its component; for a number, string
 * or boolean, a comparison too, such as `{ ">=": 0, "<": 10 }`; for a struct or tuple, matches of some of its members.
 * It's an archetype query, `Query`, when `where` gives only shared components whole values, and a `RowQuery` otherwise.
 *
 * Throws if a key isn't a registered component, `where` gives a component what isn't a match of its values, or `not`
 * names a component the query requires.
 */
export function create<const D extends Declaration>(declaration: D & Validate<D>): Of<D>;
export function create(declaration: Declaration): unknown {
    return queryIn("Query", declaration);
}

/**
 * The query a declaration gives by its `with`, `not` and `where`, its other fields left out, checked as `Query.create`
 * checks one, naming `subject` in what it throws. Its kind isn't enumerable, so spreading it gives its declaration.
 */
export const queryIn = (subject: string, declaration: Declaration): Created => {
    // Copies, so what the caller changes later neither escapes the checks nor changes what's cached by the query.
    const query = { with: declaration.with === undefined ? noKeys : [...declaration.with], not: declaration.not === undefined ? noKeys : [...declaration.not], where: whereCopy(declaration.where) };
    checkQuery(subject, query);
    return createdOf(isArchetypal(query.where) ? "archetype" : "row", query);
};

/** A query of `kind` holding `query`, its kind not enumerable. */
export const createdOf = (kind: Created["kind"], query: Omit<Created, "kind">): Created => {
    const created = { ...query };
    Object.defineProperty(created, "kind", { value: kind, enumerable: false });
    // `kind` was just defined on it.
    return created as Created;
};

/**
 * The archetype query a site's declaration gives by its `with`, `not` and `where`, or undefined when it gives none of
 * them; throws, naming `subject`, as `Query.create` does, or for a `where` matching rows.
 */
export const archetypeQueryIn = (subject: string, declaration: Declaration): Created | undefined => {
    if (declaration.with === undefined && declaration.not === undefined && declaration.where === undefined) return undefined;
    const query = queryIn(subject, declaration);
    if (query.kind !== "archetype") throw new Error(`${subject} takes an archetype query, whose where gives only shared components whole values; this one matches rows.`);
    return query;
};

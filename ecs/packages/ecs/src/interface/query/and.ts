// © 2026 Adobe. MIT License. See /LICENSE for details.
import { declarationOf, firstKeyOf, labelOf } from '../registry/names.js';
import { matchesSchema } from '../registry/schemas.js';
import { checkQuery } from './create.js';
import { queryDefinitionOf, type Created, type Declaration } from './declaration.js';
import type { Query, RowQuery } from './query-type.js';
import { comparisonOperators } from './where.js';

/** The declaration of queries `A` and `B` together: their lists concatenated, their `where`s both. */
type Both<A extends RowQuery, B extends RowQuery> = {
    readonly with: readonly [...A["with"], ...B["with"]];
    readonly not: readonly [...A["not"], ...B["not"]];
    readonly where: A["where"] & B["where"];
};

/** `A` and `B` together: an archetype query when both are. */
type And<A extends RowQuery, B extends RowQuery> = A extends Query ? B extends Query ? Query<Both<A, B>> : RowQuery<Both<A, B>> : RowQuery<Both<A, B>>;

const isComparison = (value: unknown): value is { readonly [operator: string]: unknown } => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const fields = Object.keys(value);
    return fields.length > 0 && fields.every(field => comparisonOperators.some(operator => operator === field));
};

/** Whether two values are equal: data leaf by leaf, whatever the order of their fields, and 0 equal to -0. */
const same = (a: unknown, b: unknown): boolean => {
    if (a === b || Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
    const fields = Object.keys(a);
    return fields.length === Object.keys(b).length && fields.every(field => Object.hasOwn(b, field) && same(Reflect.get(a, field), Reflect.get(b, field)));
};

/** Whether whole value `value` holds part `match`: equals it, or holds each member it names. */
const holds = (value: unknown, match: unknown): boolean => {
    if (same(value, match)) return true;
    if (isComparison(match) || typeof value !== "object" || value === null || typeof match !== "object" || match === null || Array.isArray(match)) return false;
    return Object.entries(match).every(([field, item]) => Object.hasOwn(value, field) && holds(Reflect.get(value, field), item));
};

/**
 * One match holding both `a` and `b`: either when they're the same, comparisons merged when no operator has two
 * operands, and partial structs merged member by member; undefined when they can't be merged.
 */
const merge = (a: unknown, b: unknown): unknown => {
    if (same(a, b)) return a;
    if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return undefined;
    if (isComparison(a) !== isComparison(b) || Array.isArray(a) || Array.isArray(b)) return undefined;
    const merged: { [field: string]: unknown } = { ...a };
    for (const [field, item] of Object.entries(b)) {
        if (!(field in merged)) merged[field] = item;
        else {
            const both = isComparison(a) ? same(merged[field], item) ? item : undefined : merge(merged[field], item);
            if (both === undefined) return undefined;
            merged[field] = both;
        }
    }
    return merged;
};

/**
 * One match of component `key` holding both `a` and `b`: two whole values of it only when equal; a whole struct or tuple
 * and a part of one the whole value, when it holds the part; otherwise as `merge` merges them. Undefined when they
 * can't be merged.
 */
const mergeOf = (key: symbol, a: unknown, b: unknown): unknown => {
    const type = declarationOf(key)?.type;
    const wholeA = type !== undefined && matchesSchema(type, a);
    const wholeB = type !== undefined && matchesSchema(type, b);
    if (wholeA && wholeB) return same(a, b) ? a : undefined;
    if (wholeA) return holds(a, b) ? a : undefined;
    if (wholeB) return holds(b, a) ? b : undefined;
    return merge(a, b);
};

const requireQuery = (value: unknown, which: string): Created => {
    const query = queryDefinitionOf(value);
    if (query === undefined) throw new Error(`Query.and: its ${which} argument isn't a value Query.create or Query.and returned.`);
    return query;
};

/**
 * The entities both `a` and `b` match: their `with` and `not` concatenated and their `where`s merged. An archetype query
 * when both are.
 *
 * Throws if one requires a component the other excludes, or both filter by one component with matches that can't be
 * merged: two different values, a value and a comparison, a struct or tuple and a part it doesn't hold, or one operator
 * with two operands.
 */
export function and<const A extends RowQuery, const B extends RowQuery>(a: A, b: B): And<A, B>;
export function and(a: RowQuery, b: RowQuery): unknown {
    const left = requireQuery(a, "first");
    const right = requireQuery(b, "second");
    const where: { [key: symbol]: unknown } = { ...left.where };
    for (const key of Object.getOwnPropertySymbols(right.where)) {
        const value: unknown = Reflect.get(right.where, key);
        const existing = Object.getOwnPropertySymbols(where).find(other => firstKeyOf(other) === firstKeyOf(key));
        if (existing === undefined) { where[key] = value; continue; }
        const merged = mergeOf(key, where[existing], value);
        if (merged === undefined) throw new Error(`Query.and: both queries filter by "${labelOf(key)}", with ${JSON.stringify(where[existing])} and ${JSON.stringify(value)}, which can't be merged into one match.`);
        where[existing] = merged;
    }
    const query = { with: [...left.with, ...right.with], not: [...left.not, ...right.not], where };
    checkQuery("Query.and", query);
    const created: Created = { kind: left.kind === "archetype" && right.kind === "archetype" ? "archetype" : "row", ...query };
    return created;
}

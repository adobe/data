// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { RowWhere } from './where.js';

/** What `Query.create` takes, its fields documented there; not exported from the package. */
export type Declaration = {
    readonly with?: readonly Component.Key[];
    readonly not?: readonly Component.Key[];
    readonly where?: RowWhere;
};

/** What a query holds at runtime: its kind and its declaration, every field given. */
export type Created = {
    readonly kind: "archetype" | "row";
    readonly with: readonly symbol[];
    readonly not: readonly symbol[];
    readonly where: { readonly [key: symbol]: unknown };
};

const isKeys = (value: unknown): value is readonly symbol[] => Array.isArray(value) && value.every(key => typeof key === "symbol");

/** Only `Query.create` and `Query.and` make values of kind `"archetype"` or `"row"` with these fields. */
const isQuery = (value: object): value is Created => {
    const kind: unknown = Reflect.get(value, "kind");
    const where: unknown = Reflect.get(value, "where");
    return (kind === "archetype" || kind === "row") && isKeys(Reflect.get(value, "with")) && isKeys(Reflect.get(value, "not"))
        && typeof where === "object" && where !== null;
};

/** The query `value` is, when `Query.create` or `Query.and` made it, or undefined. */
export const queryDefinitionOf = (value: unknown): Created | undefined => typeof value === "object" && value !== null && isQuery(value) ? value : undefined;

/** The archetype query `value` is; throws, naming `subject`, for a row query or a value no Query function made. */
export const requireArchetypeQuery = (subject: string, value: unknown): Created => {
    const query = queryDefinitionOf(value);
    if (query === undefined) throw new Error(`${subject}: query is a value Query.create or Query.and returned.`);
    if (query.kind !== "archetype") throw new Error(`${subject} takes an archetype query, whose where gives only shared components whole values; this one matches rows.`);
    return query;
};

/** The components every entity a query matches has: its `with` and those its `where` names; none without a query. */
export const requiredBy = (query: Created | undefined): readonly symbol[] => {
    if (query === undefined) return [];
    const where = Object.getOwnPropertySymbols(query.where);
    return where.length === 0 ? query.with : [...new Set([...query.with, ...where])];
};

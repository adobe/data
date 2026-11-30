// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { ArchetypeWhere, RowWhere } from './where.js';

/** What `Query.create` takes, its fields documented there; not exported from the package. */
export type Declaration = {
    readonly with?: readonly Component.Key[];
    readonly not?: readonly Component.Key[];
    readonly where?: RowWhere;
};

/** What a site matching whole archetypes declares of the entities it matches, as `Query.create` takes it. */
export type ArchetypeDeclaration = {
    readonly with?: readonly Component.Key[];
    readonly not?: readonly Component.Key[];
    readonly where?: ArchetypeWhere;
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

/** The components every entity a query matches has: its `with` and those its `where` names; none without a query. */
export const requiredBy = (query: Created | undefined): readonly symbol[] => {
    if (query === undefined) return [];
    const where = Object.getOwnPropertySymbols(query.where);
    return where.length === 0 ? query.with : [...new Set([...query.with, ...where])];
};

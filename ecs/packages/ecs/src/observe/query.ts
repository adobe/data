// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component, RowQuery } from '../interface/index.js';
import type { Page } from './plans.js';
import { numberOf } from './world-state.js';

export type { Page };

/** The components every entity query `Q` matches has: its `with` and those its `where` names. */
export type RequiredBy<Q> = Q extends RowQuery ? Q["with"][number] | (keyof Q["where"] & Component.Key) : never;

/**
 * How `select` gives the entities query `Q` matches: sorted by `order`, `true` for ascending, naming only components
 * the query requires; then sliced by `page`. Without `order` they follow entity order.
 */
export type SelectOptions<Q extends RowQuery> = {
    readonly order?: { readonly [K in RequiredBy<Q> & Component.Key]?: boolean };
    readonly page?: Page;
};

/** `Query.create` checked that each key a query holds is a registered component's. */
export const isKey = (key: unknown): key is Component.Key => typeof key === "symbol";

/** The components every entity a query matches has: its `with` and those its `where` names. */
export const requiredOf = (query: RowQuery): readonly Component.Key[] => {
    const where = Object.getOwnPropertySymbols(query.where);
    return where.length === 0 ? query.with : [...new Set([...query.with, ...where.filter(isKey)])];
};

/** A `where` value's identity: equal values give the same text. */
export const identityOf = (value: unknown): string => {
    if (typeof value === "number") return Object.is(value, -0) ? "n0" : `n${value}`;
    if (typeof value === "string") return `s${JSON.stringify(value)}`;
    if (typeof value === "boolean") return value ? "t" : "f";
    if (value === null) return "z";
    if (value === undefined) return "u";
    if (Array.isArray(value)) return `[${value.map(identityOf).join(",")}]`;
    if (typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${identityOf(Reflect.get(value, key))}`).join(",")}}`;
    return `?${String(value)}`;
};

/** Orders keys by their numbers in this program. */
export const byNumber = (a: symbol, b: symbol): number => numberOf(a) - numberOf(b);

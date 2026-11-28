// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Declaration } from './declaration.js';
import type { ArchetypeWhere, RowWhere } from './where.js';

declare const declared: unique symbol;

/** List `L` of declaration `D`: as declared, none when it's left out, and any components when it isn't known. */
type ListOf<D, L extends "with" | "not"> = D extends { readonly [P in L]: infer K extends readonly Component.Key[] } ? K
    : D extends { readonly [P in L]?: infer K } ? unknown extends K ? readonly [] : readonly Component.Key[] : readonly [];

/** The `where` of declaration `D`: as declared, none when it's left out, and `W` when it isn't known. */
type WhereIn<D, W> = D extends { readonly where: infer M } ? M : D extends { readonly where?: infer M } ? unknown extends M ? {} : W : {};

/**
 * A row query, the value `Query.create` or `Query.and` returned: entities with every component in `with` and every one
 * `where` names, none in `not`, and each value `where` names matching it. `D` is the type of the declaration it was
 * created from; `with`, `not` and `where` are always given, empty when it left them out. A `Query` is a row query too.
 */
export type RowQuery<D = Declaration> = {
    readonly kind: "archetype" | "row";
    readonly with: ListOf<D, "with">;
    readonly not: ListOf<D, "not">;
    readonly where: WhereIn<D, RowWhere>;
    readonly [declared]: D;
};

/**
 * An archetype query: a query whose `where` gives only shared components whole values, so it matches whole archetypes.
 * `Query.create` returns one when it can.
 */
export type Query<D = Declaration> = {
    readonly kind: "archetype";
    readonly with: ListOf<D, "with">;
    readonly not: ListOf<D, "not">;
    readonly where: WhereIn<D, ArchetypeWhere>;
    readonly [declared]: D;
};

export * as Query from './index.js';

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Shared } from '../component/value.js';

/** Values with an order, which a comparison takes. */
type Scalar = number | string | boolean;

/** Comparisons a scalar passes where each one given holds: `{ ">=": 0, "<": 10 }`. */
export type Comparison<T> = {
    readonly "=="?: T;
    readonly "!="?: T;
    readonly "<"?: T;
    readonly "<="?: T;
    readonly ">"?: T;
    readonly ">="?: T;
};

/** The operators of a comparison. */
export const comparisonOperators: readonly (keyof Comparison<unknown>)[] = ["==", "!=", "<", "<=", ">", ">="];

/**
 * What a value of type `T` matches in a row query: a value of it; for a scalar, a comparison too; for a struct or tuple,
 * matches of any of its members, the others left free.
 */
export type RowMatching<T> = [T] extends [Scalar] ? T | Comparison<T>
    : T extends readonly unknown[] ? T | { readonly [I in Extract<keyof T, `${number}`>]?: RowMatching<T[I]> }
    : T extends object ? T | { readonly [P in keyof T]?: RowMatching<T[P]> }
    : T;

/** For each component a row query's `where` names, what its value matches. */
export type RowWhere = { readonly [K in Component.Key]?: RowMatching<Component<K>> };

/** For each shared component an archetype query's `where` names, the value of it its archetypes hold. */
export type ArchetypeWhere = { readonly [K in Shared]?: Component<K> };

/** Whether every component `M` names is shared and given a whole value of it, so it matches whole archetypes. */
export type Archetypal<M> = [{ [K in keyof M]-?: K extends Shared ? [Exclude<M[K], undefined>] extends [Component<K>] ? never : K : K }[keyof M]] extends [never] ? true : false;

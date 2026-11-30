// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Archetypal } from './where.js';

/** The `where` of a query or a site's declaration `F`, or none. */
type WhereOf<F> = F extends { readonly where: infer M } ? M : {};

/** The keys `M` gives a value: those it doesn't leave optional. */
type Given<M> = { [K in keyof M]-?: {} extends Pick<M, K> ? never : K }[keyof M];

/** The components `where` of a query or a site's declaration `F` names; none for anything without one. */
export type WhereKeysOf<F> = Given<WhereOf<F>>;

/** The components of list `with` of `F`; none without one. */
type WithOf<F> = F extends { readonly with?: infer L } ? L extends readonly (infer K)[] ? K : never : never;

/**
 * The components every entity a query or a site's declaration `F` matches has: its `with` and those its `where` names;
 * none for anything without them.
 */
export type RequiredBy<F> = WithOf<F> | WhereKeysOf<F>;

/**
 * What a site's declaration `F` may give of a query: its `not` excludes nothing it requires, and with `archetype`, its
 * `where` gives only shared components whole values, so it matches whole archetypes. A `not` is checked only against a
 * `with` whose components are known.
 */
export type QueryChecks<F, Site extends "archetype" | "row"> =
    (readonly Component.Key[] extends Exclude<F extends { readonly with?: infer L } ? L : never, undefined> ? unknown
        : { readonly not?: readonly Exclude<Component.Key, RequiredBy<F>>[] })
    & (Site extends "row" ? unknown : Archetypal<WhereOf<F>> extends true ? unknown
        : { readonly where?: { readonly "error: this where gives only shared components whole values, which match whole archetypes": true } });

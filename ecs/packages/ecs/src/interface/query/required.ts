// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { WhereOf } from './create.js';
import type { RowQuery } from './query-type.js';

/** The components `where` of query `Q` names, when its declaration is known; none otherwise or for anything that isn't a query. */
export type WhereKeysOf<Q> = Q extends RowQuery<infer D> ? keyof WhereOf<D> : never;

/**
 * The components every entity query `Q` matches has: its `with` and those its `where` names; none for anything that isn't a
 * query. Matching `RowQuery<infer _D>` rather than `RowQuery` resolves for a `Q` whose `with` names a type parameter.
 */
export type RequiredBy<Q> = Q extends RowQuery<infer _D> ? Q["with"][number] | WhereKeysOf<Q> : never;

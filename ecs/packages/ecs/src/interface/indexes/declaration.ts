// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Query } from '../query/query-type.js';

/** What `Index.create` takes, its fields documented there; not exported from the package. */
export type Declaration = {
    readonly key: readonly Component.Key[];
    readonly query?: Query;
    readonly sorted?: boolean;
    readonly unique?: boolean;
};

/** An index's declaration as the world takes it: beside its query, what it requires in `has`, and what it excludes in `not`. */
export type Stored = Declaration & {
    readonly components?: { readonly has?: readonly symbol[]; readonly not?: readonly symbol[] };
};

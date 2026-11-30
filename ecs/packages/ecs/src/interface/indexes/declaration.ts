// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { ArchetypeWhere } from '../query/where.js';

/** What `Index.create` takes, its fields documented there; not exported from the package. */
export type Declaration = {
    readonly key: readonly Component.Key[];
    readonly with?: readonly Component.Key[];
    readonly not?: readonly Component.Key[];
    /** Names nothing: a spread query's empty `where`. */
    readonly where?: ArchetypeWhere;
    readonly sorted?: boolean;
    readonly unique?: boolean;
};

/** An index's declaration as the world takes it: beside it, what it requires in `has`, and what it excludes in `not`. */
export type Stored = Declaration & {
    readonly components?: { readonly has?: readonly symbol[]; readonly not?: readonly symbol[] };
};

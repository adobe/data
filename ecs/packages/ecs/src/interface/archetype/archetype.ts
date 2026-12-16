// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';

/** The components an entity spawns with: an `as const` list, `[position, velocity] as const satisfies Archetype`. */
export type Archetype = readonly Component.Key[];

export namespace Archetype {
    /** An archetype's row: each component's value, keyed by component. */
    export type Row<A extends Archetype> = { readonly [K in A[number]]: Component<K> };
}

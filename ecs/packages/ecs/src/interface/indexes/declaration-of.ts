// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Query } from '../query/query-type.js';
import { indexDefinitionOf } from '../registry/indexes.js';
import { kindOf } from '../registry/names.js';
import type { Index } from './index-type.js';

/**
 * An index's declaration as `Index.create` registered it: its key, the query its entities match, and whether it's
 * sorted or unique.
 */
export type Declared = {
    readonly key: readonly Component.Key[];
    readonly query?: Query;
    readonly sorted?: boolean;
    readonly unique?: boolean;
};

/** Registration takes only components for a key part. */
const isComponent = (key: symbol): key is Component.Key => kindOf(key) === "component";

/** The declaration `index` was created from, as registered, or undefined for a value `Index.create` didn't return. */
export const declarationOf = <D extends object>(index: Index<D>): Declared | undefined => {
    const created = indexDefinitionOf(index);
    if (created === undefined) return undefined;
    const { key, query, sorted, unique } = created.declaration;
    return {
        key: key.filter(isComponent),
        ...query === undefined ? {} : { query },
        ...sorted === undefined ? {} : { sorted },
        ...unique === undefined ? {} : { unique },
    };
};

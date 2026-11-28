// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component, Components, Entity, Query, Resource, RowQuery, World } from '../interface/index.js';
import { observeEntity } from './entity.js';
import type { Observe } from './observe.js';
import { observeCount, observeSelect } from './select.js';
import type { RequiredBy, SelectOptions } from './query.js';
import { observeResource } from './resource.js';
import type { ReadonlyResourceType, ReadonlyType } from './values.js';

export { toPromise } from './to-promise.js';
export type { Page, SelectOptions } from './query.js';

/**
 * A resource's value, then a new one after each run or tick that changed it: one whose sync point stamped it, even with
 * the same value, a reduced resource when its fold differs. A typed array's is the world's view of its elements,
 * read-only, which reads every later write, and given again once it moves.
 */
export const resource = <R extends Resource.Key>(world: World, resource: R): Observe<ReadonlyResourceType<R>> =>
    observeResource(world, resource);

/**
 * An entity's components its query requires and those optional ones it has, or `null` while it's dead or the query
 * doesn't match it; then a new value after each run or tick that wrote a listed component of it, added or removed one,
 * or despawned it. Other components' changes don't notify, nor does anything while it stays `null`. Values map over `Pick<Components, ...>`, so their symbol keys keep the declarations a consumer's emitted
 * types name them by.
 */
export const entity = <const Q extends Query, const O extends readonly Component.Key[] = []>(
    world: World,
    entity: Entity,
    query: Q,
    options?: { readonly optional?: O },
): Observe<({ readonly [K in keyof Pick<Components, RequiredBy<Q>>]: ReadonlyType<K> } & { readonly [K in keyof Pick<Components, O[number]>]?: ReadonlyType<K> }) | null> =>
    observeEntity(world, entity, query, options?.optional ?? []);

/**
 * The entities a query matches, its `where` tested on each one's values, sorted by `order` if given, and with a `page`,
 * at most `limit` of them from `offset`; then a new value after each run or tick whose result differs. Nothing when
 * it's the same, even if matching entities were written. Throws for a page whose offset or limit isn't a non-negative
 * integer.
 */
export const select = <const Q extends RowQuery>(world: World, query: Q, options?: SelectOptions<Q>): Observe<readonly Entity[]> =>
    observeSelect(world, query, options);

/** The number of entities a query matches; then a new one after each run or tick that changed it. */
export const count = <const Q extends RowQuery>(world: World, query: Q): Observe<number> =>
    observeCount(world, query);

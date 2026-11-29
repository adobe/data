// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Component, Resource, type Entity, type World, Query } from '../interface/index.js';
import { Observe } from './index.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

declare const world: World;
declare const entity: Entity;

const point = Symbol("observeTypeTest/point");
const persistent = Symbol("observeTypeTest/persistent");
const shared = Symbol("observeTypeTest/shared");
const time = Symbol("observeTypeTest/time");
const pixels = Symbol("observeTypeTest/pixels");
declare module '@adobe/ecs' {
    export interface Components {
        [point]: { type: { readonly x: number } };
        [persistent]: { type: true };
        [shared]: { type: true };
    }
    export interface Resources {
        [time]: { type: number };
        [pixels]: { type: Uint8Array; length: 16 };
    }
}

// The module's `Observe` has the shape of the package root's.
check<Equal<Observe<number>, (notify: (value: number) => void) => () => void>>();

// A resource's value, read-only.
const observedTime: Observe<number> = Observe.resource(world, time);
// @ts-expect-error a resource's value has its type
Observe.resource(world, time)((value: string) => { void value; });
// @ts-expect-error only resources are observed by key
Observe.resource(world, point);

// A typed array resource's value is the world's view of it, whose elements observers read but don't assign.
const observedPixels: Observe<Resource.ReadonlyTypedArray<Uint8Array>> = Observe.resource(world, pixels);
Observe.resource(world, pixels)(view => {
    const read: number = view[0] + view.length + view.indexOf(3);
    const copy: Uint8Array = view.slice();
    copy[0] = read;
    for (const element of view.subarray(2, 4)) void element;
    // @ts-expect-error an observer assigns no element
    view[0] = 1;
    // @ts-expect-error nor sets them
    view.set([1, 2]);
    // @ts-expect-error nor fills them
    view.fill(0);
    // @ts-expect-error nor sorts them
    view.sort();
    // @ts-expect-error nor writes through a subarray
    view.subarray(1).fill(0);
    // @ts-expect-error an observed view isn't a writable typed array
    const writable: Uint8Array = view;
    void writable;
});

// An entity's listed components, required present and optional possibly, or null.
const observedBoth: Observe<({ readonly [point]: { readonly x: number } } & { readonly [shared]?: true }) | null> = Observe.entity(world, entity, Query.create({ with: [point] }), { optional: [shared] });
Observe.entity(world, entity, Query.create({ with: [point] }))(value => {
    if (value === null) return;
    check<Equal<typeof value[typeof point]["x"], number>>();
    // @ts-expect-error only listed components are observed
    void value[shared];
    // @ts-expect-error observed values are read-only
    value[point].x = 1;
});
Observe.entity(world, entity, Query.create({}), { optional: [point] })(value => {
    // @ts-expect-error an optional component may be missing
    void value?.[point].x;
});
// @ts-expect-error the whole-entity form is gone: list the components
Observe.entity(world, entity);
// @ts-expect-error an observed entity may be dead
Observe.entity(world, entity, Query.create({ with: [point] }))((value: { readonly [point]: { readonly x: number } }) => { void value; });
// @ts-expect-error only components are observed on an entity
Observe.entity(world, entity, Query.create({}), { optional: [time] });

// Queries: a row query's where tests each entity's values; `order` names only components the query requires; `count`
// takes no `order` or `page`.
const query = Query.create({ with: [persistent], not: [shared], where: { [persistent]: true } });
const options: Observe.SelectOptions<typeof query> = { order: { [persistent]: true } };
const selected: Observe<readonly Entity[]> = Observe.select(world, query, options);
// A where's keys are required, so order may name them.
Observe.select(world, Query.create({ where: { [point]: { x: { ">": 0 } } } }), { order: { [point]: true } });
const selectedAll: Observe<readonly Entity[]> = Observe.select(world, Query.create({}));
const counted: Observe<number> = Observe.count(world, Query.create({ with: [persistent], where: { [persistent]: { "!=": true } } }));
const paged: Observe<readonly Entity[]> = Observe.select(world, Query.create({ with: [persistent] }), { order: { [persistent]: true }, page: { offset: 20, limit: 10 } });
Observe.select(world, Query.create({ with: [point], where: { [point]: { x: 1 } } }))(entities => {
    // @ts-expect-error selected entities are read-only
    entities.push(entity);
});
// @ts-expect-error an entity's query is an archetype query
Observe.entity(world, entity, Query.create({ where: { [persistent]: true } }));
// @ts-expect-error order may only sort by required components
Observe.select(world, Query.create({ with: [persistent] }), { order: { [shared]: true } });
// @ts-expect-error a where value has its component's type
Observe.select(world, Query.create({ with: [point], where: { [point]: { x: "one" } } }));
// @ts-expect-error count has no order
Observe.count(world, Query.create({ with: [persistent] }), { order: { [persistent]: true } });
// @ts-expect-error count has no page
Observe.count(world, Query.create({ with: [persistent] }), { page: { offset: 0, limit: 10 } });
// @ts-expect-error a page has an offset and a limit
Observe.select(world, Query.create({ with: [persistent] }), { page: { limit: 10 } });
// @ts-expect-error queries list only components
Observe.select(world, Query.create({ with: [time] }));

// The first value of any observer.
const first: Promise<number> = Observe.toPromise(Observe.count(world, Query.create({})));

void [observedTime, observedPixels, observedBoth, selected, selectedAll, counted, paged, first];

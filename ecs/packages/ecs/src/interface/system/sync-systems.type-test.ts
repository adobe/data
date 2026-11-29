// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Resource } from '../resource/resource.js';
import { Component } from '../component/component.js';
import { Entity } from '../entity/entity.js';
import { System } from './system.js';
import { Query } from '../query/query-type.js';
import type { Create } from '../world/create.js';
import type { World } from '../world/world.js';
import type { Plugin } from '../plugin/plugin.js';
import type { ChangeSet } from './sync-system-body.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const source = Symbol("syncSystemsTypeTest/source");
const hidden = Symbol("syncSystemsTypeTest/hidden");
const slot = Symbol("syncSystemsTypeTest/slot");
const parent = Symbol("syncSystemsTypeTest/parent");
const time = Symbol("syncSystemsTypeTest/time");
const inDocument = Symbol("syncSystemsTypeTest/inDocument");
const kept = Symbol("syncSystemsTypeTest/kept");
const saved = Symbol("syncSystemsTypeTest/saved");
const region = Symbol("syncSystemsTypeTest/region");

declare module '@adobe/ecs' {
    export interface Components {
        [source]: { type: number };
        [region]: { type: number; shared: true };
        [hidden]: { type: true };
        [slot]: { type: number };
        [parent]: { type: Entity; reference: "owner" };
        [kept]: { type: number; [inDocument]: true };
    }
    export interface Resources {
        [time]: { type: number };
        [saved]: { type: number; [inDocument]: true };
    }
    export interface Traits<N> {
        readonly [inDocument]: N extends unknown ? true : never;
    }
}

// An exited system's context holds every resource, the lookups it declares, and its commands.
const other = System.exited({ query: Query.create({ with: [source] }) }, (_, context) => {
    void context.resources;
    // @ts-expect-error no lookups declared
    void context.lookup;
    void context.commands;
});

// An exited system's query may have a where of shared components' whole values, which its row reads.
System.exited({ query: Query.create({ where: { [region]: 1 } }) }, row => {
    const read: number = row[region];
    void read;
});
// @ts-expect-error not a row query
System.exited({ query: Query.create({ where: { [source]: { ">": 1 } } }) }, () => {});
// @ts-expect-error a field an exited system doesn't declare
System.exited({ components: { with: [source] } }, () => {});

// An entered system is declared as an exited one: its row, read-only, as it is after the sync point, and a context
// with every resource, the lookups it declares, and its commands.
const arrived = System.entered({
    query: Query.create({ with: [source], not: [hidden], where: { [region]: 2 } }),
    optional: [kept],
    lookup: { parents: { query: Query.create({ with: [parent] }) } },
    after: [other],
}, (row, { resources, commands, lookup }) => {
    check<Equal<typeof row.entity, Entity>>();
    const value: number = row[source];
    const at: number = row[region];
    const maybe: number | undefined = row[kept];
    const now: number = resources[time];
    void lookup.parents(row.entity);
    commands.despawn(row.entity);
    // @ts-expect-error an entered system's row is read-only
    row[source] = 1;
    // @ts-expect-error only what the query requires and optional are in the row
    void row[parent];
    void value; void at; void maybe; void now;
});
check<Equal<typeof arrived, System<never>>>();
// @ts-expect-error no lookups declared
System.entered({ query: Query.create({ with: [source] }) }, (_, context) => { void context.lookup; });
// @ts-expect-error not a row query
System.entered({ query: Query.create({ where: { [source]: { ">": 1 } } }) }, () => {});
// @ts-expect-error a field an entered system doesn't declare
System.entered({ components: { with: [source] } }, () => {});
// @ts-expect-error a query is required
System.entered({}, () => {});
// @ts-expect-error what the body reads is inferred, never declared
System.entered({ query: Query.create({ with: [source] }), read: [source] }, () => {});
// @ts-expect-error nor for an exited system
System.exited({ query: Query.create({ with: [source] }), read: [source] }, () => {});
// Ordered with other sync systems, and they with it.
System.exited({ query: Query.create({ with: [source] }), before: [arrived] }, () => {});
// @ts-expect-error not with a tick system
System.entered({ query: Query.create({ with: [source] }), after: [System.create({}, () => {})] }, () => {});
declare const arrivedWorld: World;
// @ts-expect-error run doesn't take an entered system
void arrivedWorld.run(arrived);
// Optional components beside the query, read where the entity had them.
System.exited({ query: Query.create({ with: [source] }), optional: [slot] }, row => {
    const read: number | undefined = row[slot];
    void read;
});

// Exited systems read the stopping row; it's read-only.
System.exited({
    query: Query.create({ with: [slot, parent], not: [hidden] }),
    after: [other],
}, (row, { resources, commands }) => {
    const value: number = row[slot];
    const target: Entity = row[parent];
    const now: number = resources[time];
    commands.despawn(target);
    // @ts-expect-error an exited system's row is read-only
    row[slot] = 1;
    // @ts-expect-error only what the query requires is in the row
    void row[source];
    void value; void now;
});
System.exited({ query: Query.create({}) }, () => {});

// Changes systems see only the components they watch.
System.changes({ watch: [source, parent] }, (changes, { commands }) => {
    check<Equal<typeof changes, ChangeSet<typeof source | typeof parent>>>();
    void commands;
    check<Equal<typeof changes.written, readonly (typeof source | typeof parent)[]>>();
    for (const group of changes.groups) {
        check<Equal<typeof group.from, readonly (typeof source | typeof parent)[] | null>>();
        for (const entity of group.entities) {
            const before: number | null = changes.previous(entity, source);
            const after: Entity | null = changes.next(entity, parent);
            // @ts-expect-error only watched components
            changes.next(entity, hidden);
            void before; void after;
        }
    }
});

// A trait of your own watches every component and resource declaring it.
System.changes({ watch: [inDocument, source] }, changes => {
    check<Equal<typeof changes, ChangeSet<typeof kept | typeof source, typeof saved>>>();
    // Those written through rows, by key or by trait.
    check<Equal<typeof changes.written, readonly (typeof kept | typeof source)[]>>();
});
// Every component, and the resources chosen, by key or trait.
System.changes({ watch: { components: true, resources: [time, inDocument] } }, changes => {
    check<Equal<typeof changes, ChangeSet<Component.Key, typeof time | typeof saved>>>();
});
System.changes({ watch: { components: [inDocument], resources: [] } }, changes => {
    check<Equal<typeof changes, ChangeSet<typeof kept>>>();
});
// @ts-expect-error components lists components and traits, resources resources and traits
System.changes({ watch: { components: [time], resources: [source] } }, () => {});

// Changes and exited systems are systems `run` never takes: added, they run in sync points.
check<Equal<typeof other, System<never>>>();
const unnamedChanges = System.changes({ watch: [source] }, changes => { void changes.groups; });
check<Equal<typeof unnamedChanges, System<never>>>();
const tick = System.create({}, () => {});
declare const create: Create;
const world: World = create();
world.add(other);
world.add(unnamedChanges);
world.remove(other);
// @ts-expect-error run doesn't take an exited system
void world.run(other);
// @ts-expect-error nor a changes system
void world.run(unnamedChanges);
// @ts-expect-error nor with its changes
void world.run(other, { changes: true });

// A composite holding one is added, as a resource's release is paired with what creates it, and never run.
const paired = System.create([tick, other]);
check<Equal<typeof paired, System<never>>>();
const declared = System.create({ systems: [tick, unnamedChanges] });
check<Equal<typeof declared, System<never>>>();
const nested = System.create([System.create([tick]), paired]);
check<Equal<typeof nested, System<never>>>();
world.add(paired);
world.add(nested);
world.remove(paired);
// @ts-expect-error run doesn't take a composite holding an exited system
void world.run(paired);
// @ts-expect-error nor a composite holding one within another
void world.run(nested);
const plugin: Plugin = { systems: [tick, other, paired] };
void plugin;

// Changes and exited systems are ordered only with each other.
System.exited({ query: Query.create({ with: [source] }), before: [other], after: [unnamedChanges] }, () => {});
// @ts-expect-error an exited system isn't ordered with a tick system
System.exited({ query: Query.create({ with: [source] }), after: [tick] }, () => {});
// @ts-expect-error nor a changes system
System.changes({ watch: [source], before: [tick] }, () => {});
// @ts-expect-error nor a tick system with an exited system
System.create({ after: [other] }, () => {});
// @ts-expect-error nor a composite with a changes system
System.create({ systems: [tick], before: [unnamedChanges] });

// A readonly system without components may run only once something declaring a trait of your own changed.
System.create({ readonly: true, changed: [inDocument] }, () => {});
// @ts-expect-error only traits of your own: a key isn't one
System.create({ readonly: true, changed: [kept] }, () => {});
// @ts-expect-error a trait filter is a readonly system's
System.create({ changed: [inDocument] }, () => {});
// @ts-expect-error a trait filter runs a system without components once
System.create({ readonly: true, changed: [inDocument], components: { query: Query.create({ with: [kept] }) } }, () => {});

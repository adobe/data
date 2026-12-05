// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from '../entity/entity.js';
import { Index } from '../indexes/index-type.js';
import { System } from './system.js';
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const place = Symbol("writableLookupsTest/place");
const health = Symbol("writableLookupsTest/health");
const target = Symbol("writableLookupsTest/target");
const owner = Symbol("writableLookupsTest/owner");

declare module '@adobe/ecs' {
    export interface Components {
        [place]: { type: { x: number; y: number } };
        [health]: { type: number };
        [target]: { type: Entity };
        [owner]: { type: Entity; reference: "weak" };
    }
}

// A lookup's `write` components are writable in the row it finds, which requires them; the rest stay read-only.
System.create({
    components: { with: [target] },
    lookup: { enemy: { with: [health], write: [place] } },
}, (row, { lookup }) => {
    const enemy = lookup.enemy(row[target]);
    if (enemy === null) return;
    check<Equal<typeof enemy[typeof place]["x"], number>>();
    enemy[place] = { x: 1, y: enemy[health] };
    // @ts-expect-error only its write components are writable
    enemy[health] = 0;
});

// With `changed`, the row also says whether what it watches changed.
System.create({ lookup: { enemy: { write: [health], changed: [health] } } }, ({ lookup }) => {
    const enemy = lookup.enemy(Entity.none);
    if (enemy === null) return;
    check<Equal<typeof enemy.changed, boolean>>();
    enemy[health] = 1;
});

// An index lookup's rows stay read-only.
const byHealth = Index.create({ key: [health] });
System.create({
    lookup: {
        // @ts-expect-error an index lookup writes nothing
        found: { index: byHealth, write: [place] },
    },
}, () => {});

// A readonly system's lookups write nothing.
System.create({
    readonly: true,
    lookup: {
        // @ts-expect-error a readonly system writes nothing
        enemy: { write: [health] },
    },
}, () => {});

// Exited, entered and changes systems' lookups write nothing.
System.exited({
    with: [target],
    lookup: {
        // @ts-expect-error a sync system's lookups write nothing
        enemy: { write: [health] },
    },
}, () => {});

// A reference changes only through commands.
System.create({
    lookup: {
        // @ts-expect-error a reference is never written
        enemy: { write: [owner] },
    },
}, () => {});

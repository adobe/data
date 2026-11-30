// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { Entity, Query, type Schema, System, World } from "../../index.js";
import { Observe } from "../../observe/index.js";
import { createWorld } from "../index.js";

const meshSource = Symbol("asyncLoading/meshSource");
const hidden = Symbol("asyncLoading/hidden");
const meshSlot = Symbol("asyncLoading/meshSlot");
const meshReady = Symbol("asyncLoading/meshReady");
const nextToken = Symbol("asyncLoading/nextToken");
const requests = Symbol("asyncLoading/requests");

type Request = { readonly entity: Entity; readonly token: number; readonly path: string };

declare module "@adobe/ecs" {
    interface Components {
        [meshSource]: { type: string };
        [hidden]: { type: true };
        /** The token of the slot's load; a new one each time the slot starts over. */
        [meshSlot]: { type: Schema.Type<{ type: "integer" }> };
        /** The loaded mesh's handle, which exists only while its slot does. */
        [meshReady]: { type: Schema.Type<{ type: "integer" }>; within: typeof meshSlot };
    }
    interface Resources {
        [nextToken]: { type: Schema.Type<{ type: "integer" }>; default: 1 };
        [requests]: { type: Schema.Type<{ type: "array"; items: { type: "object"; properties: { entity: { type: "integer"; format: "entity" }; token: { type: "integer" }; path: { type: "string" } } } }>; default: [] };
    }
}


/** Meshes loaded outside the world, by handle: as GPU buffers are. */
const loaded = new Map<number, string>();
let nextHandle = 1;
const load = async (path: string): Promise<number> => {
    loaded.set(nextHandle, path);
    return nextHandle++;
};

const visible = Query.create({ with: [meshSource], not: [hidden] });

// 1. Each entity that starts being visible gets a slot with a fresh token, and its load is requested; the application
// starts requested loads.
const request = System.entered({ query: visible }, (row, { resources, commands }) => {
    const token = resources[nextToken];
    resources[nextToken] = token + 1;
    commands.add(row.entity, meshSlot, token);
    resources[requests] = [...resources[requests], { entity: row.entity, token, path: row[meshSource] }];
});

// 2. Each entity that stops being visible loses its slot, at the next sync point.
const drop = System.exited({ query: visible }, (row, { commands }) => {
    commands.remove(row.entity, meshSlot);
});

// 3. A completed load arrives as a run of its own. A visible slot whose token still matches gets the mesh; a stale
// one, or one whose entity is hidden while its removal is pending, releases it.
const apply = System.create({
    lookup: { slots: { query: Query.and(visible, Query.create({ with: [meshSlot] })) } },
}, ({ lookup, commands }, input: { readonly entity: Entity; readonly token: number; readonly handle: number }) => {
    if (lookup.slots(input.entity)?.[meshSlot] === input.token) commands.add(input.entity, meshReady, input.handle);
    else loaded.delete(input.handle);
});

// 4. When the slot goes, its mesh goes with it, and an exited system releases what was loaded.
const release = System.exited({ query: Query.create({ with: [meshReady] }) }, row => { loaded.delete(row[meshReady]); });

const spawn = System.create({}, ({ commands }) => {
    commands.spawn([meshSource])({ [meshSource]: "ship.glb" });
    commands.spawn([meshSource])({ [meshSource]: "rock.glb" });
});
const settle = System.create({}, () => {});
const hide = System.create({}, ({ commands }, input: { readonly entity: Entity }) => {
    commands.add(input.entity, hidden);
});

it("loads resources asynchronously for visible entities' slots, and releases them when the slot goes", async () => {
    await using world = createWorld();
    world.add(System.create([request, drop, release]));
    await world.run(spawn);
    const [ship, rock] = await Observe.toPromise(Observe.resource(world, requests));
    // The rock is hidden before its load completes, so its result is stale when it arrives.
    await world.run(hide, { entity: rock.entity });
    for (const { entity, token, path } of [ship, rock]) await world.run(apply, { entity, token, handle: await load(path) });
    const ready = await Observe.toPromise(Observe.select(world, Query.create({ with: [meshReady] })));
    expect(await Promise.all(ready.map(async entity => loaded.get((await Observe.toPromise(Observe.entity(world, entity, Query.create({ with: [meshReady] }))))?.[meshReady] ?? 0)))).toEqual(["ship.glb"]);
    expect([...loaded.values()]).toEqual(["ship.glb"]);
    await world.run(hide, { entity: ship.entity });
    // The exited system's removal of the slot applies at the next sync point.
    expect(loaded.size).toBe(1);
    await world.run(settle);
    expect(await Observe.toPromise(Observe.count(world, Query.create({ with: [meshReady] })))).toBe(0);
    expect(loaded.size).toBe(0);
});

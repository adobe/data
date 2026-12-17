// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { definitionOf } from "../../interface/registry/index.js";
import { createWorld } from "./create.js";
import { splitOf } from "./split.js";
import { kernelOf } from "./attach-kernel.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";

const place = Symbol("writableLookupsTest/place");
const health = Symbol("writableLookupsTest/health");
const frozen = Symbol("writableLookupsTest/frozen");
const target = Symbol("writableLookupsTest/target");
const amount = Symbol("writableLookupsTest/amount");
const picks = Symbol("writableLookupsTest/picks");

declare module "@adobe/ecs" {
    interface Components {
        [place]: { type: { x: number; y: number } };
        [health]: { type: number };
        [frozen]: { type: true };
        [target]: { type: Entity };
        [amount]: { type: number };
    }
    interface Resources {
        [picks]: { type: readonly Entity[] | null; default: null };
    }
}

const spawned: Entity[] = [];
const spawn = System.create(({ commands }) => {
    spawned.length = 0;
    for (let k = 0; k < 8; k++) {
        spawned.push(k % 4 === 3
            ? commands.spawn([place, health, frozen])({ [place]: { x: k, y: 0 }, [health]: 10 * k, [frozen]: true })
            : commands.spawn([place, health])({ [place]: { x: k, y: 0 }, [health]: 10 * k }));
    }
});
/** One aimer per entity spawned, each at the entity of the same number. */
const aim = System.create({}, ({ commands }, input: { readonly entities: readonly Entity[] }) => {
    for (const entity of input.entities) commands.spawn([target, amount])({ [target]: entity, [amount]: 1 });
});

/** Each aimer moves its target, unless it's frozen, to `x` 100 plus its health and `y` its amount. */
const pushAsWritten = System.create({
    kernel: false,
    components: { with: [target, amount] },
    lookup: { other: { with: [health], not: [frozen], write: [place] } },
}, (row, { lookup }) => {
    const other = lookup.other(row[target]);
    if (other !== null) other[place] = { x: 100 + other[health], y: row[amount] };
});
const pushKernel = System.create({
    kernel: true,
    components: { with: [target, amount] },
    lookup: { other: { with: [health], not: [frozen], write: [place] } },
}, (row, { lookup }) => {
    const other = lookup.other(row[target]);
    if (other !== null) other[place] = { x: 100 + other[health], y: row[amount] };
});
/** A system without rows: moves the entities in the `picks` resource, by their ids. */
const pushPicked = System.create({
    lookup: { other: { not: [frozen], write: [place] } },
}, ({ lookup, resources }) => {
    const ids = resources[picks] ?? [];
    for (let k = 0; k < ids.length; k++) {
        const other = lookup.other(ids[k]);
        if (other !== null) other[place] = { x: 200 + k, y: other[place].y };
    }
});

/** Each aimer adds its amount to its target's health, reading whether that changed since it last ran. */
const heal = System.create({
    kernel: true,
    components: { with: [target, amount] },
    lookup: { other: { write: [health], changed: [health] } },
}, (row, { lookup }) => {
    const other = lookup.other(row[target]);
    if (other !== null && other.changed) other[health] += row[amount];
});
const healths: { entity: Entity; health: number }[] = [];
const readHealths = System.create({ readonly: true, components: { with: [health] } }, row => {
    healths.push({ entity: row.entity, health: row[health] });
});

const seen: Entity[] = [];
/** The entities whose place changed since it last ran. */
const watch = System.create({ readonly: true, components: { with: [place], changed: [place] } }, row => {
    seen.push(row.entity);
});
const places: { entity: Entity; x: number; y: number }[] = [];
const readPlaces = System.create({ readonly: true, components: { with: [place] } }, row => {
    places.push({ entity: row.entity, x: row[place].x, y: row[place].y });
});

const placesNow = async (world: ReturnType<typeof createWorld>): Promise<readonly (readonly [number, number])[]> => {
    places.length = 0;
    await world.run(readPlaces);
    return spawned.map(entity => {
        const found = places.find(item => item.entity === entity);
        return found === undefined ? [NaN, NaN] : [found.x, found.y];
    });
};

const changedNow = async (world: ReturnType<typeof createWorld>): Promise<readonly number[]> => {
    seen.length = 0;
    await world.run(watch);
    return seen.map(entity => spawned.findIndex(item => item === entity)).sort((a, b) => a - b);
};

const lanes = [
    { name: "as written", system: pushAsWritten, wasm: false },
    { name: "a JS kernel", system: pushKernel, wasm: false },
    { name: "a WASM kernel", system: pushKernel, wasm: true },
] as const;

describe("writable lookups", () => {
    for (const { name, system, wasm } of lanes) {
        it(`write whole values of the rows they find, stamping only those changed, in ${name}`, async () => {
            await using world = createWorld({ [workers]: 0 }, { wasm });
            await world.run(spawn);
            await changedNow(world);
            // Aim at entities 1 and 2, and at 3, which is frozen, and a despawned-looking entity.
            await world.run(aim, { entities: [spawned[1], spawned[2], spawned[3], Entity.none] });
            await world.run(system);
            expect(await placesNow(world)).toEqual([[0, 0], [110, 1], [120, 1], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0]]);
            expect(await changedNow(world)).toEqual([1, 2]);
            expect(await changedNow(world)).toEqual([]);
        });
    }
    for (const wasm of [false, true]) {
        it(`add to what they write and read its changed, in a ${wasm ? "WASM" : "JS"} kernel`, async () => {
            await using world = createWorld({ [workers]: 0 }, { wasm });
            await world.run(spawn);
            await world.run(aim, { entities: [spawned[1], spawned[1], spawned[3]] });
            await world.run(heal);
            healths.length = 0;
            await world.run(readHealths);
            const healthOf = (k: number): number | undefined => healths.find(item => item.entity === spawned[k])?.health;
            // The second aimer at entity 1 sees the first's write as a change.
            expect([healthOf(0), healthOf(1), healthOf(3)]).toEqual([0, 12, 31]);
        });
    }
    it("compile to WASM and to JS reading and writing the leaves of the rows they find", async () => {
        const definition = definitionOf(pushKernel);
        const description = kernelOf(pushKernel);
        if (definition?.kind !== "system" || description === undefined) throw new Error("not a compiled leaf");
        expect(description.program).not.toBeNull();
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
    });
    it("write from a system without rows of its own", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await changedNow(world);
        const pick = System.create({}, ({ resources }, input: { readonly ids: readonly Entity[] }) => {
            resources[picks] = input.ids;
        });
        await world.run(pick, { ids: [spawned[5], spawned[7], spawned[0]] });
        await world.run(pushPicked);
        expect(await placesNow(world)).toEqual([[202, 0], [1, 0], [2, 0], [3, 0], [4, 0], [200, 0], [6, 0], [7, 0]]);
        expect(await changedNow(world)).toEqual([0, 5]);
    });
    it("keep a system's rows apart from what its lookups write", () => {
        const define = (): unknown => System.create({
            kernel: false,
            components: { with: [target, place] },
            lookup: { other: { write: [place] } },
        }, (row, { lookup }) => {
            const other = lookup.other(row[target]);
            if (other !== null) other[place] = row[place];
        });
        expect(define).toThrow(`lookup "other" writes "writableLookupsTest/place", which the system's own rows read or write`);
    });
    it("order a writer through a lookup against readers of what it writes", () => {
        const reader = System.create({ components: { with: [place, amount] } }, row => {
            row[amount] = row[place].x;
        });
        expect(() => System.create([pushAsWritten, reader])).toThrow("both access \"writableLookupsTest/place\"");
        expect(() => System.create([pushAsWritten, System.create({ systems: [reader], after: [pushAsWritten] })])).not.toThrow();
    });
    it("split a system's rows across workers unless it writes through a lookup", () => {
        const plain = System.create({ components: { with: [place] } }, row => {
            row[place] = { x: 1, y: 2 };
        });
        const split = (system: System): boolean | undefined => {
            const definition = definitionOf(system);
            return definition?.kind === "system" ? splitOf(definition) : undefined;
        };
        expect(split(plain)).toBe(true);
        expect(split(pushKernel)).toBe(false);
        expect(split(pushAsWritten)).toBe(false);
    });
});

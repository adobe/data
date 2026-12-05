// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity } from "../../interface/entity/entity.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { readEntity, select } from "./reads.test-helper.js";
import { createWorld } from "./create.js";
import { countingWorkers } from "./platforms.test-helper.js";

/** Kernels writing through lookups with workers, beside a system that splits its rows: built in node and from source in chromium. */

const total = Symbol("writableLookupWorkersTest/total");
const follows = Symbol("writableLookupWorkersTest/follows");
const step = Symbol("writableLookupWorkersTest/step");
const touched = Symbol("writableLookupWorkersTest/touched");
const doubled = Symbol("writableLookupWorkersTest/doubled");

declare module "@adobe/ecs" {
    interface Components {
        [total]: { type: number };
        [follows]: { type: Entity };
        [step]: { type: number };
        [touched]: { type: number };
        [doubled]: { type: number };
    }
}

/** Many followers add to one target each, several to the same one: rows run apart would lose some additions. */
const accumulate = System.create({
    kernel: true,
    components: { with: [follows, step] },
    lookup: { other: { write: [total] } },
}, (row, { lookup }) => {
    const other = lookup.other(row[follows]);
    if (other !== null) other[total] = other[total] + row[step];
});

/** Counts the targets whose total changed since it last ran. */
const count = System.create({ kernel: true, components: { with: [total, touched], changed: [total] } }, row => {
    row[touched] = row[touched] + 1;
});

/** An ordinary kernel, whose rows split across workers. */
const double = System.create({ kernel: true, components: { with: [step, doubled] } }, row => {
    row[doubled] = row[step] * 2;
});

const targets: Entity[] = [];
const seed = System.create({}, ({ commands }) => {
    targets.length = 0;
    for (let k = 0; k < 300; k++) targets.push(commands.spawn([total, touched])({ [total]: 0, [touched]: 0 }));
    for (let k = 0; k < 6000; k++) commands.spawn([follows, step, doubled])({ [follows]: k % 7 === 0 ? Entity.none : targets[(k * 13) % 200], [step]: k % 5, [doubled]: 0 });
});

/**
 * Every target's total and how many runs saw it changed, sorted, after 4 rounds, and the run tasks posted to workers
 * by the writer through a lookup and by the ordinary kernel.
 */
export const simulate = async (threads: number, wasm: boolean): Promise<{ readonly rows: readonly string[]; readonly writerTasks: number; readonly splitTasks: number }> => {
    const counting = countingWorkers();
    const ecs = createWorld({ [workers]: threads }, { minimumChunk: 64, wasm, pool: counting.platform });
    try {
        await ecs.run(seed);
        await ecs.run(count);
        const posted = (): number => counting.posted("run") + counting.posted("window");
        let writerTasks = 0;
        for (let round = 0; round < 4; round++) {
            const before = posted();
            await ecs.run(accumulate);
            writerTasks += posted() - before;
            await ecs.run(count);
        }
        const split = posted();
        await ecs.run(double);
        const splitTasks = posted() - split;
        const rows = await Promise.all((await select(ecs, Query.create({ with: [total] }))).map(async entity => {
            const values = await readEntity(ecs, entity, [total, touched]);
            return values === null ? [] : [values[total], values[touched]];
        }));
        return { rows: rows.map(row => JSON.stringify(row)).sort(), writerTasks, splitTasks };
    }
    finally {
        await ecs.dispose();
    }
};

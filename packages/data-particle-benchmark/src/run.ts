// © 2026 Adobe. MIT License. See /LICENSE for details.
import { implementations } from "./implementations.js";
import { check, measure, memoryFloor } from "./measure.js";

/**
 * `node dist/run/run.js <implementation> [particles]`: checks the implementation's move on a few particles, then prints
 * the fastest and median single move of `particles` (1M by default) as a JSON line. `--names` lists the
 * implementations and the memory floor.
 */
const floor = "memory floor";
const [name, countArgument] = process.argv.slice(2);
if (name === "--names") {
    console.log(JSON.stringify([floor, ...Object.keys(implementations)]));
    process.exit(0);
}
const create = name === undefined ? undefined : implementations[name];
if (name === undefined || (create === undefined && name !== floor)) throw new Error(`usage: run.js <${[floor, ...Object.keys(implementations)].join("|")}> [particles]`);
const count = Number(countArgument ?? 1_000_000);

if (create === undefined) {
    console.log(`result ${JSON.stringify({ name, count, moved: Math.ceil(count / 4), ...await memoryFloor(count) })}`);
} else {
    await check(name, create);
    console.log(`result ${JSON.stringify({ name, count, moved: Math.ceil(count / 4), ...await measure(create, count) })}`);
}
process.exit(0);

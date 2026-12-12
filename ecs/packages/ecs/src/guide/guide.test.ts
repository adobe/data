// © 2026 Adobe. MIT License. See /LICENSE for details.
import { checkChapters } from "ecs-guide-checks";

/** What each chapter teaches, which its prose names as code and its program does, by its name. */
const teaches: { readonly [chapter: string]: readonly string[] } = {
    keys: ["Symbol()", "declare module \"@adobe/ecs\"", "Components", "Resources", "row[score]", "resources[bonus]", "default"],
    resources: ["Resources", "default", "World.create", "readonly: true", "run", "ReadonlyMap", "Entity"],
    entities: ["Components", "type: true", "as const", "Archetype.Row", "commands.spawn", "commands.remove", "with: [...Particle]"],
    systems: ["System.create", "with", "not", "readonly: true", "optional: [velocity]"],
    ticks: ["clock", "delta", "cadence", "always", "resources: { changed: [elapsed] }", "wake", "reduce[wake]", "world.add", "world.remove"],
    scheduling: ["after", "during", "System.create([heal, hit])", "during: [update]", "before: [difficulty]"],
    "sync-points": ["commands.spawn", "commands.add", "commands.despawn", "after: [spawn]", "readonly: true", "commands.despawnWhere({ with: [keyDown] })"],
    "change-filters": ["resources: { changed: [level] }", "changed: [score]", "resources: { is: [map], not: [paused] }", "resources[map]"],
    input: ["world.run(hit, { amount: 3 })", "target: \"entity\""],
    queries: ["with", "not", "where", "Query.create", "Query.and", "{ ...activeRed }", "Query", "RowQuery", "commands.despawnWhere"],
    "changes-entered-exited": ["System.entered", "System.exited", "System.changes", "world.add(handles)", "world.dispose()", "changes.previous", "changes.next", "changes.written"],
    traits: ["reference: \"owner\"", "reference: \"weak\"", "within: typeof selected", "interface Traits<N>", "Component.With<typeof instanced>"],
    lookups: ["lookup: { enemy: { with", "lookup.enemy(", "changed: [health]", "changed", "write: [health]"],
    indexes: ["Index.create", "key", "lookup: { at: { index: grid } }", "sorted: true", "{ \">=\": 90 }", "order: byScore", "unique: true", "key: []", "length", "at(i)", "changed: true"],
    kernels: ["kernel: true", "kernel: false", "F32", "Uint8Array", "length: 8", "resources[trail]["],
    reductions: ["reduce: \"+\"", "\"max\"", "reduce[total]("],
    gpu: ["kernel: \"gpu\"", "System.render", "accessors", "tables", "table.bind(pass)", "table.count", "Gpu.wgsl(draw)"],
    hierarchies: ["reference: \"owner\"", "up: { through: parent }", "up", "null"],
    identity: ["explode"],
    threads: ["interface Threads", "thread: \"audio\"", "world.share(", "World.join(", "{ threads: [\"audio\"] }", "audio.run"],
    shared: ["shared: true", "commands.spawn(Unit, {", "row[cell]", "commands.add", "where: { [cell]: [4, 0] }", "filter", "changed: [position]"],
    dom: ["thread: \"main\"", "cadence", "always", "commands.add", "is: [stage]", "style.translate", "changed: [position]"],
    canvas: ["changed: [clock]", "is: [pen]", "key: []", "clearRect(", "arc(", "fill()", "getImageData("],
    plugins: ["interface PluginConfig", "Plugin<\"surface\">", "systems", "connect", "Plugin.start(", "using"],
    fusing: ["kernel: true", "after: [regenerate]", "after: [hurt]", "System.create([regenerate, hurt, show, tally])"],
};

/**
 * Changes to each chapter's program, each taking away a point it teaches, which its output catches: each its code as
 * written, once in the program, what takes its place, and the failure it then prints, where it's one.
 */
const mutations: { readonly [chapter: string]: readonly (readonly [string, string, string?])[] } = {
    keys: [
        ["default: 5 ", ""],
        ["export const score = Symbol();", "export const score = Symbol.for(\"score\");", "a component's key score is a top-level `Symbol()` constant of this module"],
        ["export const score = Symbol();", "export const score = [Symbol()][0];", "a component's key score is a top-level `Symbol()` constant of this module"],
        ["        [score]: { type: number };\n", "", "System \"award\" has \"score\", which isn't a registered component: declare it beside its key, in interface Components or Resources."],
    ],
    resources: [["World.create({ [gravity]: -1.6 })", "World.create()"], ["default: -9.8 ", ""], ["{ default: -Infinity }", "{}"]],
    entities: [["commands.remove(row.entity, enemy);", ""], ["{ [position]: [0, 10, 0] }", "{}"]],
    systems: [
        ["not: [frozen]", "not: []"], ["System.create([count, fail])", "System.create([fail])"],
    ],
    ticks: [["world.remove(advance);", ""]],
    scheduling: [["after: [hit] ", ""], ["during: [update] ", ""], ["{ before: [difficulty] }, ", ""]],
    "sync-points": [["commands.add(hero, health, 5);", ""], ["after: [spawn] ", ""], ["commands.despawn(commands.spawn([health])({ [health]: 1 }));", "commands.spawn([health])({ [health]: 1 });"], ["watched.add(watch);", ""], ["const watch = System.create({ readonly: true, ", "const watch = System.create({ "], ["commands.despawnWhere({ with: [keyDown] });", ""]],
    "change-filters": [["resources: { changed: [level] } ", ""], [", changed: [score]", ""], [", not: [paused]", ""], ["is: [map], ", ""]],
    input: [["target: \"entity\",", ""]],
    queries: [["not: [frozen], where", "where"], ["where: { [team]: 1 } } }", "where: { [team]: 2 } } }"], ["{ ...activeRed }", "{ ...active }"], ["commands.despawnWhere(dead);", ""], ["{ \"<=\": 0 }", "{ \"<\": 0 }"]],
    "changes-entered-exited": [["open.add(row[handle]);", ""], ["open.delete(row[handle]);", ""], ["await world.dispose();", ""], ["changes.previous(entity, handle)", "null"], ["world.add(handles);", ""], ["row[size] += 1;", ""]],
    traits: [["; reference: \"owner\"", ""], ["; reference: \"weak\"", ""], ["; within: typeof selected", ""]],
    lookups: [["with: [health], not: [frozen]", "with: [health]"], ["with: [health], changed: [health]", "with: [health]"], ["not: [frozen], write: [health]", "write: [health]"]],
    indexes: [["sorted: true, ", ""], ["unique: true, ", ""], [", changed: true", ""], ["key: [cell]", "key: [crowded]"]],
    kernels: [["resources[trail][Math.trunc(row[position][0])] = 1;", ""]],
    reductions: [["reduce[count](1);", ""], ["reduce: \"max\"", "reduce: \"+\""]],
    gpu: [[", dotSize: size", ""]],
    hierarchies: [[", up: { through: parent }", ""]],
    threads: [["audio.add(listen);", ""], ["await audio.run(mix);", ""]],
    shared: [
        [", [velocity]: [4, 0]", ""], ["with: [position], where: { [cell]: [4, 0] }", "with: [position]"],
        ["with: [position], filter: { [cell]: (at, { resources }) => resources[camera]?.sees(at) === true } }", "with: [position] }"],
        ["changed: [position], ", ""], ["await world.run(cross);", ""], ["await world.run(look, { x: 2, y: 2 });", ""],
    ],
    dom: [["row[dot].remove();", ""], ["commands.add(row.entity, dot, element);", ""]],
    canvas: [["context.fill();", ""]],
    plugins: [["        return () => surface.removeEventListener(\"click\", listener);\n", "        return () => {};\n"], ["[clicking, reporting]", "[clicking]"]],
};

checkChapters({ folder: new URL(".", import.meta.url), teaches, mutations });

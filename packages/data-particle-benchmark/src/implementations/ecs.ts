// © 2026 Adobe. MIT License. See /LICENSE for details.
import { gpuDevice, Query, System, World, workers, type F32, type Schema, type U32 } from "@adobe/ecs";
import type { ParticleMove } from "../particle-move.js";

// The scenario of @adobe/ecs's own `move` benchmark (ecs/packages/ecs/src/perftest/particles.ts).

const color = Symbol("particle/color");
const mass = Symbol("particle/mass");
const position = Symbol("particle/position");
const velocity = Symbol("particle/velocity");
const visible = Symbol("particle/visible");
const enabled = Symbol("particle/enabled");

type Vec3 = Schema.Type<{ type: "array"; items: { type: "number"; precision: 1 }; minItems: 3; maxItems: 3 }>;

declare module "@adobe/ecs" {
    export interface Components {
        [color]: { type: U32 };
        [mass]: { type: F32 };
        [position]: { type: Vec3 };
        [velocity]: { type: Vec3 };
        [visible]: { type: true };
        [enabled]: { type: true };
    }
}

const archetypes = [
    [color, mass, position, velocity, visible, enabled] as const,
    [color, mass, position, velocity, visible] as const,
    [color, mass, position, velocity, enabled] as const,
    [color, mass, position, velocity] as const,
] as const;

const spawn = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let i = 0; i < input.count; i++) {
        commands.spawn(archetypes[i % 4]!)({ [color]: 0xff00ff, [mass]: 10, [position]: [i + 1, i + 1, i + 1], [velocity]: [-i, -i, -i] });
    }
});

const moving = Query.create({ with: [velocity, position, visible, enabled] });

const moveKernel = System.create({ kernel: true, components: { query: moving } }, row => {
    const [px, py, pz] = row[position];
    const [vx, vy, vz] = row[velocity];
    row[position] = [px + vx, py + vy, pz + vz];
});

const moveRows = System.create({ components: { query: moving } }, row => {
    const [px, py, pz] = row[position];
    const [vx, vy, vz] = row[velocity];
    row[position] = [px + vx, py + vy, pz + vz];
});

const moveGpu = System.create({ kernel: "gpu", components: { query: moving } }, row => {
    const [px, py, pz] = row[position];
    const [vx, vy, vz] = row[velocity];
    row[position] = [px + vx, py + vy, pz + vz];
});

let found: number[] = [];
const read = System.create({ readonly: true, components: { query: moving } }, row => { found.push(...row[position]); });

/**
 * @adobe/ecs: a kernel compiled to WASM, the same kernel in JS (as a page without cross-origin isolation runs it), or a
 * plain row system, on the world's thread and `workers` pool workers; or a GPU kernel over the world's GPU copy of the
 * components, each move timed until the GPU finished it.
 */
export const ecs = (options: { mode: "wasm" | "js" | "rows"; workers?: number } | { mode: "gpu"; device: GPUDevice }): ParticleMove => {
    if (options.mode === "js" || options.mode === "rows") Object.defineProperty(globalThis, "crossOriginIsolated", { value: false, configurable: true });
    let world: World;
    return {
        setup: async count => {
            world = World.create(options.mode === "gpu" ? { [gpuDevice]: options.device, [workers]: 0 } : { [workers]: options.workers ?? 0 });
            await world.run(spawn, { count });
        },
        move: options.mode === "gpu"
            ? async () => { await world.run(moveGpu); await options.device.queue.onSubmittedWorkDone(); }
            : () => world.run(options.mode === "rows" ? moveRows : moveKernel),
        positions: async () => {
            found = [];
            await world.run(read);
            return found;
        },
    };
};

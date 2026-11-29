// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Component, type Gpu, gpuDevice, Query, Resource, System, workers } from "@adobe/ecs";
import type * as Ecs from "@adobe/ecs";
import type { Create } from "./world/create.js";

// A consumer emits declarations for the values it makes from the public interface, naming no internal module.
export const position = Symbol("indexTypeTest/position");
export const slot = Symbol("indexTypeTest/slot");
export const element = Symbol("indexTypeTest/element");
export const scale = Symbol("indexTypeTest/scale");
declare module "@adobe/ecs" {
    interface Components {
        [position]: { type: number };
        [slot]: { type: number };
        [element]: { type: HTMLElement; thread: "main" };
    }
    interface Resources {
        [scale]: { type: number };
    }
}
export const move = System.create({ components: { query: Query.create({ with: [position] }) } }, (row, { resources }) => { row[position] += resources[scale]; });
export const show = System.create({ components: { query: Query.create({ with: [position, element] }) } }, row => { row[element].textContent = String(row[position]); });
export const all = System.create({ systems: [move, show] });
export const draw = System.render({ shader: { accessors: { place: position } } }, () => {});
export const release = System.exited({ query: Query.create({ with: [element] }) }, row => { row[element].remove(); });
declare const create: Create;
declare const wgsl: typeof Gpu.wgsl;
export const world = create({ [workers]: 4, [gpuDevice]: null });
export const read = System.create({ readonly: true, components: { query: Query.create({ with: [position, slot] }) } }, () => {});
export const readOne = System.create({ readonly: true, lookup: { at: { query: Query.create({ with: [position, slot] }) } } }, () => {});
export const report = world.run(all);
export const shader = wgsl(draw);
export const added = world.add(read);
export const releasing = world.add(release);

// Only types a consumer declares with are named; the rest are inferred where wanted.
// @ts-expect-error a thread's name is keyof Threads
export type NoThread = Ecs.Thread;
// @ts-expect-error the cadence's value is Resource<typeof cadence>
export type NoCadence = Ecs.Cadence;
// @ts-expect-error changes, exited and entered systems are systems: no Finalizer
export type NoFinalizer = Ecs.Finalizer;
// @ts-expect-error queries are made by Query.create: no Rule
export type NoRule = Ecs.Rule;
// @ts-expect-error an archetype is a list of components declared as const
export const noArchetype: Ecs.Archetype = [position];
// @ts-expect-error a trait's key is keyof Traits<never, never>
export type NoTraitKey = Ecs.Trait.Key;
// @ts-expect-error observer systems read a world: no Observe
export type NoObserve = Ecs.Observe<number>;
// @ts-expect-error nor its helpers
export type NoToPromise = typeof Ecs.Observe.toPromise;
// @ts-expect-error nor what world.observe held
export type NoObservers = Ecs.Observers;

// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype, Vec3 } from "@adobe/ecs";

const position = Symbol("archetypeTypeTest/position");
const label = Symbol("archetypeTypeTest/label");
const scale = Symbol("archetypeTypeTest/scale");
declare module "@adobe/ecs" {
    interface Components {
        [position]: { type: Vec3 };
        [label]: { type: string };
    }
    interface Resources {
        [scale]: { type: number };
    }
}

// An archetype is an `as const` list of components; its row is each one's value, keyed by component.
export const Particle = [position, label] as const satisfies Archetype;
export const row: Archetype.Row<typeof Particle> = { [position]: [0, 0, 0], [label]: "a" };
// @ts-expect-error a row holds a value of each of its components
export const missing: Archetype.Row<typeof Particle> = { [position]: [0, 0, 0] };
// @ts-expect-error a row's value is its component's type
export const wrong: Archetype.Row<typeof Particle> = { [position]: [0, 0, 0], [label]: 1 };
// @ts-expect-error a resource isn't a component
export const withResource = [position, scale] as const satisfies Archetype;

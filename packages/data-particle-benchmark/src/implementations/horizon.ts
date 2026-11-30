// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isEnabled, isVisible, type ParticleMove } from "../particle-move.js";

type Vector = { readonly x: number; readonly y: number; readonly z: number };

const uuid = (): string => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
});

/**
 * Horizon emulated as in adobe/data's original perftest: UUID entities, a map of maps of immutable components, and a
 * precomputed list of the visible and enabled entities, its best case.
 */
export const horizon = (): ParticleMove => {
    let components = new Map<string, Map<string, unknown>>();
    let moving: string[] = [];
    const set = (entity: string, name: string, value: unknown) => {
        let entry = components.get(entity);
        if (!entry) components.set(entity, entry = new Map());
        entry.set(name, value);
    };
    // The stored values are only ever the Vector this file writes.
    const vector = (entity: string, name: string): Vector => components.get(entity)!.get(name) as Vector;
    return {
        setup: count => {
            components = new Map();
            moving = [];
            for (let i = 0; i < count; i++) {
                const entity = uuid();
                set(entity, "color", { value: 0xff00ff });
                set(entity, "mass", { value: 10 });
                set(entity, "position", { x: i + 1, y: i + 1, z: i + 1 });
                set(entity, "velocity", { x: -i, y: -i, z: -i });
                if (isVisible(i)) set(entity, "visible", true);
                if (isEnabled(i)) set(entity, "enabled", true);
                if (isVisible(i) && isEnabled(i)) moving.push(entity);
            }
        },
        move: () => {
            for (let i = 0; i < moving.length; i++) {
                const entity = moving[i]!;
                const p = vector(entity, "position");
                const v = vector(entity, "velocity");
                set(entity, "position", { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z });
            }
        },
        positions: () => moving.flatMap(entity => { const p = vector(entity, "position"); return [p.x, p.y, p.z]; }),
    };
};

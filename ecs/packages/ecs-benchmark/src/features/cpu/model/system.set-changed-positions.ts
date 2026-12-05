// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { position } from "../../../model/index.js";

/**
 * `BM_ChangedComponents`' writes: the position of a different 1% of `entities` each frame, every hundredth from the
 * frame's number on, set to `{ x: frame % 1000, y: index }`.
 */
export const setChangedPositions: System<{ readonly entities: readonly Entity[]; readonly frame: number }> = System.create({}, ({ commands }, input: { readonly entities: readonly Entity[]; readonly frame: number }) => {
    const x = input.frame % 1000;
    for (let j = input.frame % 100; j < input.entities.length; j += 100) {
        const entity = input.entities[j];
        if (entity !== undefined) commands.add(entity, position, { x, y: j });
    }
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, type I32, System } from "@adobe/ecs";
import { position } from "../../../model/index.js";
import { listedEntities } from "./internal/resource.listed-entities.js";

/**
 * `BM_ChangedComponents`' writes: the position of a different 1/128 of the listed entities each frame, stepping through
 * the list from the frame's low seven bits by 128, each set to `{ x: frame & 1023, y: its place in the list }` through
 * a lookup. Only the rows written are stamped changed.
 */
export const setChangedPositions: System<{ readonly frame: I32 }> = System.create({
    lookup: { moved: { write: [position] } },
}, ({ resources, lookup }, input: { readonly frame: I32 }) => {
    const entities = resources[listedEntities] ?? [];
    const x = input.frame & 1023;
    for (let j = input.frame & 127; j < entities.length; j += 128) {
        const moved = lookup.moved(entities[j] ?? Entity.none);
        if (moved !== null) moved[position] = { x, y: j };
    }
});

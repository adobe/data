// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type I32, System } from "@adobe/ecs";
import { position } from "../../../model/index.js";

/**
 * `BM_ChangedComponents`' writes: the position of a different 1% of the entities each frame, those whose id is the
 * frame's number modulo 100, set to `{ x: frame % 1000, y: id }`. Only the rows written are stamped changed.
 */
export const setChangedPositions: System<{ readonly frame: I32 }> = System.create({ kernel: true, components: { with: [position] } }, (row, _context, input: { readonly frame: I32 }) => {
    const id = row.entity;
    if (id % 100 === input.frame % 100) row[position] = { x: input.frame % 1000, y: id };
});

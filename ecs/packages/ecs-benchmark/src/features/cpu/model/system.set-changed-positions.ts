// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type I32, System } from "@adobe/ecs";
import { position } from "../../../model/index.js";

/**
 * `BM_ChangedComponents`' writes: the position of a different 1/128 of the entities each frame, those whose id's low
 * seven bits are the frame's, set to `{ x: frame & 1023, y: id }`. Only the rows written are stamped changed.
 */
export const setChangedPositions: System<{ readonly frame: I32 }> = System.create({ kernel: true, components: { with: [position] } }, (row, _context, input: { readonly frame: I32 }) => {
    const id = row.entity;
    if ((id & 127) === (input.frame & 127)) row[position] = { x: input.frame & 1023, y: id };
});

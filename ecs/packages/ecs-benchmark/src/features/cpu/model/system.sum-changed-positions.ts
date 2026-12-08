// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { position } from "../../../model/index.js";
import { checksum } from "./internal/resource.checksum.js";

/** `BM_ChangedComponents`' reactive system: `x + y` of each position changed since it last ran. */
export const sumChangedPositions: System = System.create({ kernel: true, components: { changed: [position] } }, (row, { reduce }) => {
    reduce[checksum](row[position].x + row[position].y);
});

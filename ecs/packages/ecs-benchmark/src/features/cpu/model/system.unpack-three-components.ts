// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { data, position, target, velocity } from "../../../model/index.js";
import { checksum } from "./internal/resource.checksum.js";

/**
 * `BM_UnpackThreeComponents`: components one and two, and `getOptionalComponentThree`, for each probe's entity, one
 * field of each it holds.
 */
export const unpackThreeComponents: System = System.create({ kernel: true,     components: { with: [target] },
    lookup: { found: { with: [position, velocity], optional: [data] } },
}, (row, { lookup, reduce }) => {
    const found = lookup.found(row[target]);
    if (found === null) return;
    const three = found[data];
    reduce[checksum](found[position].x + found[velocity].x + (three !== undefined ? three.seed : 0));
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { position, target, velocity } from "../../../model/index.js";
import { checksum } from "./internal/resource.checksum.js";

/** `BM_UnpackTwoComponents`: `getComponentOne` and `getComponentTwo` for each probe's entity. */
export const unpackTwoComponents: System = System.create({ kernel: true,     components: { query: Query.create({ with: [target] }) },
    lookup: { found: { query: Query.create({ with: [position, velocity] }) } },
}, (row, { lookup, reduce }) => {
    const found = lookup.found(row[target]);
    if (found !== null) reduce[checksum](found[position].x + found[position].y + found[velocity].x + found[velocity].y);
});

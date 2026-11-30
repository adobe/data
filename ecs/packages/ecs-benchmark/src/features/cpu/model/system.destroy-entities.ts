// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { position, velocity } from "../../../model/index.js";

/** `BM_DestroyEntities`: `destroy` for each entity `createMinimal` made. */
export const destroyEntities: System = System.create({ kernel: true, components: { query: Query.create({ with: [position, velocity] }) } }, (row, { commands }) => {
    commands.despawn(row.entity);
});

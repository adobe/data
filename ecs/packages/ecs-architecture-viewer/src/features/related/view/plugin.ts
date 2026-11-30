// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { entityOf, on, root } from "../../../view/index.js";
import { hover } from "../model/index.js";
import { tintRelated } from "./plugin/system.tint-related.js";

/** What's related to the place under the pointer, tinted wherever it's shown. */
export const plugin: Plugin<typeof root> = {
    systems: [tintRelated],
    connect: (world, { [root]: page }) => on(page, "map-hover", event => void world.run(hover, { entity: entityOf(event) })),
};

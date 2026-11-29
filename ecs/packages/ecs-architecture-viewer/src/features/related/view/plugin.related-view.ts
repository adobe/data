// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { entityOf, on, root } from "../../../view/index.js";
import { hover } from "../model/index.js";
import { outlineRelated } from "./plugin.related-view/system.outline-related.js";

/** What's related to the place under the pointer, outlined wherever it's shown. */
export const relatedView: Plugin<typeof root> = {
    systems: [outlineRelated],
    connect: (world, { [root]: page }) => on(page, "map-hover", event => void world.run(hover, { entity: entityOf(event) })),
};

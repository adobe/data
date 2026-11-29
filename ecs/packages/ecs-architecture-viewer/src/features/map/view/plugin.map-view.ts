// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { mapElements } from "../elements/index.js";
import { focusFolder } from "../model/index.js";
import { all, define, entityOf, on, root } from "../../../view/index.js";
import { findSurface } from "./system.find-surface.js";
import { relayout } from "./plugin.map-view/system.relayout.js";
import { renderMap } from "./plugin.map-view/system.render-map.js";

/**
 * The map on the page within the app's root: the document's folders, drawn as it's loaded and as a folder is shown
 * alone, a folder's button showing it alone and the trail's showing a folder above it again.
 */
export const mapView: Plugin<typeof root> = {
    systems: [findSurface, renderMap],
    connect: (world, { [root]: page }) => {
        define(mapElements);
        const changed = (): void => void world.run(relayout);
        addEventListener("resize", changed);
        return all(
            on(page, "folder-focus", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "map-crumb", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "folder-toggle", changed),
            () => removeEventListener("resize", changed),
        );
    },
};

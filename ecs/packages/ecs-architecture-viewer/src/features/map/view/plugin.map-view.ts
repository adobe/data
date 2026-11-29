// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { mapElements } from "../elements/index.js";
import { focusFolder, toggleFeature } from "../model/index.js";
import { all, define, entityOf, on, root } from "../../../view/index.js";
import { findSurface } from "./system.find-surface.js";
import { relayout } from "./plugin.map-view/system.relayout.js";
import { renderMap } from "./plugin.map-view/system.render-map.js";

/**
 * The map on the page within the app's root: the document's folders, drawn as it's loaded and as a folder is shown
 * alone and as features expand, a folder's button showing it alone, a feature's expanding or collapsing its
 * sub-features, and the trail's showing a folder above it again.
 */
export const mapView: Plugin<typeof root> = {
    systems: [findSurface, renderMap],
    connect: (world, { [root]: page }) => {
        define(mapElements);
        // What's held is drawn as the page is first laid out, a document or the message saying how to load one.
        void world.run(relayout);
        return all(
            on(page, "folder-focus", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "map-crumb", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "folder-toggle", () => void world.run(relayout)),
            on(page, "feature-expand", event => void world.run(toggleFeature, { entity: entityOf(event) })),
        );
    },
};

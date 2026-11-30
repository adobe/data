// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { MapFolder, mapElements } from "../elements/index.js";
import { focusFolder, toggleFeature, toggleFold, toggleLayer } from "../model/index.js";
import { all, define, entityOf, on, root } from "../../../view/index.js";
import { findSurface } from "./system.find-surface.js";
import { bindFolds } from "./plugin.map-view/system.bind-folds.js";
import { relayout } from "./plugin.map-view/system.relayout.js";
import { renderMap } from "./plugin.map-view/system.render-map.js";
import { showLayers } from "./plugin.map-view/system.show-layers.js";

/**
 * The map on the page within the app's root: the document's folders, drawn as it's loaded and as a folder is shown
 * alone and as features expand, its folders opening and folding as their folds show, a folder's button showing it
 * alone, a feature's expanding or collapsing its sub-features, the trail's showing a folder above it again, and a
 * layer's toggle opening or folding every folder of the layer; what's drawn over it is drawn again as its geometry changes.
 */
export const mapView: Plugin<typeof root> = {
    systems: [findSurface, renderMap, bindFolds, showLayers],
    connect: (world, { [root]: page }) => {
        define(mapElements);
        // What's held is drawn as the page is first laid out, a document or the message saying how to load one.
        void world.run(relayout);
        return all(
            on(page, "folder-focus", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "map-crumb", event => void world.run(focusFolder, { entity: entityOf(event) })),
            on(page, "folder-toggle", event => {
                // The folder has opened or folded already, so its links are drawn again as it now shows.
                void world.run(toggleFold, { entity: entityOf(event), inside: event.target instanceof MapFolder && event.target.variant === "modules" });
                void world.run(relayout);
            }),
            // The map's laid-out geometry has changed, as the page zooms, or a font loads, so its links are drawn again.
            on(page, "map-resize", () => void world.run(relayout)),
            on(page, "layer-toggle", event => void world.run(toggleLayer, { layer: event.detail.layer })),
            on(page, "feature-expand", event => void world.run(toggleFeature, { entity: entityOf(event) })),
        );
    },
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Plugin, World, workers } from "@adobe/ecs";
import { root } from "../../../view/index.js";
import { linksView } from "../../links/view/index.js";
import { mapModel } from "../../map/model/index.js";
import { mapPorts } from "../../map/ports/index.js";
import { mapView } from "../../map/view/index.js";
import { notesView } from "../../notes/view/index.js";
import { relatedView } from "../../related/view/index.js";
import type { App } from "./function.create-app/type.app.js";

/**
 * Starts the viewer on the page within `element`: a world holding it as the app's root, where the map's view finds its
 * `<architecture-map>`, with the map's model, which keeps where each node shows, its view, which draws the document,
 * and its ports, which load it, and the views of the links between its places, what's related to what's hovered, and
 * notes.
 */
export const createApp = (element: HTMLElement): App => {
    const world = World.create({ [workers]: 0, [root]: element });
    const plugins = Plugin.start(world, [mapModel, mapView, linksView, relatedView, notesView, mapPorts], { [root]: element });
    return {
        world,
        dispose: async () => {
            plugins[Symbol.dispose]();
            await world.dispose();
        },
    };
};

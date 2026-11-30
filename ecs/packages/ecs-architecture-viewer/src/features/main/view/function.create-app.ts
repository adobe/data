// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Plugin, World, workers } from "@adobe/ecs";
import { root } from "../../../view/index.js";
import * as LinksView from "../../links/view/index.js";
import * as MapModel from "../../map/model/index.js";
import * as MapPorts from "../../map/ports/index.js";
import * as MapView from "../../map/view/index.js";
import * as NotesView from "../../notes/view/index.js";
import * as RelatedModel from "../../related/model/index.js";
import * as RelatedView from "../../related/view/index.js";
import type { App } from "./function.create-app/type.app.js";

/**
 * Starts the viewer on the page within `element`: a world holding it as the app's root, where the map's view finds its
 * `<architecture-map>`, with the map's model, which keeps where each node shows, its view, which draws the document,
 * and its ports, which load it, what's related to what's pinned and hovered, and the views of the links between its
 * places, what's related, and notes.
 */
export const createApp = (element: HTMLElement): App => {
    const world = World.create({ [workers]: 0, [root]: element });
    const plugins = Plugin.start(world, [MapModel.plugin, MapView.plugin, LinksView.plugin, RelatedModel.plugin, RelatedView.plugin, NotesView.plugin, MapPorts.plugin], { [root]: element });
    return {
        world,
        dispose: async () => {
            plugins[Symbol.dispose]();
            await world.dispose();
        },
    };
};

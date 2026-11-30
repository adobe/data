// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { linksElements } from "../elements/index.js";
import { define } from "../../../view/index.js";
import { drawLinks } from "./plugin/system.draw-links.js";
import { findLinkLayer } from "./plugin/system.find-link-layer.js";
import { heatLinks } from "./plugin/system.heat-links.js";

/** The links between the map's places, drawn over it as it's drawn and as its layout changes, the hovered node's thick, in front. */
export const plugin: Plugin = {
    systems: [findLinkLayer, drawLinks, heatLinks],
    connect: () => {
        define(linksElements);
        return () => {};
    },
};

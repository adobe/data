// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { pinned } from "../../../notes/model/index.js";
import { hovered } from "../../../related/model/index.js";
import { linkLayer } from "./resource.link-layer.js";

/** Draws the pinned node's links and the hovered node's thick, in front; while a node is pinned, links under the pointer stay as they are. */
export const heatLinks: System = System.create({
    readonly: true,
    resources: { changed: [hovered, pinned, linkLayer], is: [linkLayer] },
}, ({ resources }) => {
    const pinnedNode = resources[pinned], hoveredNode = resources[hovered];
    resources[linkLayer].locked = pinnedNode !== null;
    resources[linkLayer].hot = [...new Set([pinnedNode, hoveredNode].flatMap(node => node === null ? [] : [String(node)]))];
});

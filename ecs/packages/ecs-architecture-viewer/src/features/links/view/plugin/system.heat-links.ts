// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { hovered } from "../../../related/model/index.js";
import { linkLayer } from "./resource.link-layer.js";

/** Draws the hovered node's links thick, in front. */
export const heatLinks: System = System.create({
    readonly: true,
    resources: { changed: [hovered, linkLayer], is: [linkLayer] },
}, ({ resources }) => {
    const node = resources[hovered];
    resources[linkLayer].hot = node === null ? null : String(node);
});

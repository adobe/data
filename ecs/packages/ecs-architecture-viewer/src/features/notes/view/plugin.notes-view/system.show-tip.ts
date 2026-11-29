// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { node } from "../../../../model/index.js";
import { surface } from "../../../map/view/index.js";
import { hovered } from "../../../related/model/index.js";
import { pinned } from "../../model/index.js";
import { tip } from "./resource.tip.js";

/** Shows the hovered node's doc comment beside the place under the pointer, unless its note is pinned. */
export const showTip: System = System.create({
    readonly: true,
    resources: { changed: [hovered, pinned, tip], is: [tip, surface] },
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ resources, lookup }) => {
    const shown = resources[tip], over = resources[hovered];
    const place = resources[surface].hoveredPlace;
    const doc = over === null || over === resources[pinned] ? "" : lookup.nodes(over)?.[node].doc ?? "";
    shown.text = doc;
    shown.anchor = doc === "" || place === null ? null : place.getBoundingClientRect();
});

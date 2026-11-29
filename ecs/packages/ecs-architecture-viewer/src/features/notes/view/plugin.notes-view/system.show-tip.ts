// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { node, type MapNode } from "../../../../model/index.js";
import { surface } from "../../../map/view/index.js";
import { hovered } from "../../../related/model/index.js";
import { pinned } from "../../model/index.js";
import { tip } from "./resource.tip.js";

/**
 * Shows the hovered node's doc comment beside the place under the pointer, and the object type its type names,
 * expanded, unless its note is pinned.
 */
export const showTip: System = System.create({
    readonly: true,
    resources: { changed: [hovered, pinned, tip], is: [tip, surface] },
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ resources, lookup }) => {
    const shown = resources[tip], over = resources[hovered];
    const place = resources[surface].hoveredPlace;
    const shownNode = over === null || over === resources[pinned] ? undefined : lookup.nodes(over)?.[node];
    shown.text = shownNode?.doc ?? "";
    shown.code = shownNode === undefined ? "" : expansionOf(shownNode);
    shown.anchor = (shown.text === "" && shown.code === "") || place === null ? null : place.getBoundingClientRect();
});

/** The object type a node's type names, `Range = { start: number; end: number }`, or empty where it names none. */
const expansionOf = (shown: MapNode): string => {
    if (shown.expanded === undefined) return "";
    const type = shown.kind === "system" ? shown.inputType ?? "" : shown.type ?? "";
    const name = shown.kind === "event" ? /^CustomEvent<\s*(.*?)\s*>$/.exec(type)?.[1] ?? type : type;
    return `${name} = ${shown.expanded}`;
};

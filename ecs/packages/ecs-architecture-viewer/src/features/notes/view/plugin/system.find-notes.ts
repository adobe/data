// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { findSurface, surface } from "../../../map/view/index.js";
import { note } from "./resource.note.js";
import { tip } from "./resource.tip.js";

/** Puts a `<map-tip>` and a `<map-note>` on the map's surface, as the surface changes. */
export const findNotes: System = System.create({
    after: [findSurface],
    resources: { changed: [surface] },
}, ({ resources }) => {
    const map = resources[surface];
    resources[tip] = map === null ? null : map.querySelector("map-tip") ?? map.appendChild(document.createElement("map-tip"));
    resources[note] = map === null ? null : map.querySelector("map-note") ?? map.appendChild(document.createElement("map-note"));
});

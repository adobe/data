// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { findSurface, surface } from "../../../map/view/index.js";
import { linkLayer } from "./resource.link-layer.js";

/** Puts a `<map-links>` over the map, in its surface's overlay, as the surface changes. */
export const findLinkLayer: System = System.create({
    after: [findSurface],
    resources: { changed: [surface] },
}, ({ resources }) => {
    const map = resources[surface];
    if (map === null) {
        resources[linkLayer] = null;
        return;
    }
    resources[linkLayer] = map.overlay.querySelector("map-links") ?? map.overlay.appendChild(document.createElement("map-links"));
});

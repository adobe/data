// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { shownPlaces } from "../../../map/model/index.js";
import { places, surface } from "../../../map/view/index.js";
import { related } from "../../model/index.js";

/**
 * Outlines every place of the hovered node and its neighbours, and the layer showing any of them hidden in a collapsed
 * sub-feature, and no other, as they change and as the map is drawn.
 */
export const outlineRelated: System = System.create({
    readonly: true,
    resources: { changed: [related, places], is: [surface, places] },
}, ({ resources }) => {
    for (const element of resources[surface].content.querySelectorAll("[related]")) element.removeAttribute("related");
    for (const entity of resources[related]) {
        const at = resources[shownPlaces].get(entity)?.place ?? entity;
        for (const element of resources[places].get(at) ?? []) element.setAttribute("related", "");
    }
});

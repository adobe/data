// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { places, surface } from "../../../map/view/index.js";
import { related } from "../../model/index.js";

/** Outlines every place of the hovered node and its neighbours, and no other, as they change and as the map is drawn. */
export const outlineRelated: System = System.create({
    readonly: true,
    resources: { changed: [related, places], is: [surface, places] },
}, ({ resources }) => {
    for (const element of resources[surface].content.querySelectorAll("[related]")) element.removeAttribute("related");
    for (const entity of resources[related]) for (const element of resources[places].get(entity) ?? []) element.setAttribute("related", "");
});

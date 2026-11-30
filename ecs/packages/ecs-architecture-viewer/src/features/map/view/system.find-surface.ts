// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { ArchitectureMap } from "../elements/index.js";
import { root } from "../../../view/index.js";
import { surface } from "./resource.surface.js";

/** Finds the map's surface, the app's root or the `<architecture-map>` within it, as the root changes. */
export const findSurface: System = System.create({
    resources: { changed: [root] },
}, ({ resources }) => {
    const page = resources[root];
    resources[surface] = page instanceof ArchitectureMap ? page : page?.querySelector("architecture-map") ?? null;
});

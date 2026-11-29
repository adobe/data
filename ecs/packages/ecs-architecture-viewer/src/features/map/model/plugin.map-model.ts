// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { placeNodes } from "./system.place-nodes.js";

/** What the map shows of a document, kept headless: where each node shows as the focus and expansion change. */
export const mapModel: Plugin = {
    systems: [placeNodes],
};

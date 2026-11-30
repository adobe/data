// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { relate } from "./system.relate.js";

/** What's related, kept headless: the pinned and hovered nodes and their neighbours, as either changes. */
export const plugin: Plugin = {
    systems: [relate],
};

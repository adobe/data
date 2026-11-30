// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "./type.map-node.js";

/**
 * What the map calls a plugin, every one of which is `plugin`: its feature and layer, by the folder of its file,
 * `todos view` for `features/todos/view/plugin.ts`, and `app view` for the root's `view/plugin.ts`.
 */
export const pluginLabel = (plugin: MapNode): string => {
    if (plugin.file === undefined) return plugin.name;
    const folders = plugin.file.split("/").slice(0, -1);
    const layer = folders.at(-1);
    return layer === undefined ? plugin.name : `${folders.at(-2) ?? "app"} ${layer}`;
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { ArchitectureMap } from "./element.architecture-map.js";
import { MapBox } from "./element.map-box.js";
import { MapFolder } from "./element.map-folder.js";
import { MapRow } from "./element.map-row.js";

/** The map's elements by their tag names, as a view defines them. */
export const mapElements: {
    readonly "architecture-map": typeof ArchitectureMap;
    readonly "map-folder": typeof MapFolder;
    readonly "map-box": typeof MapBox;
    readonly "map-row": typeof MapRow;
} = { "architecture-map": ArchitectureMap, "map-folder": MapFolder, "map-box": MapBox, "map-row": MapRow };

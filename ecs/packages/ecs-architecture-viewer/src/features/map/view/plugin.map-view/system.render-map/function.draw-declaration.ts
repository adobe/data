// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * A component's or resource's row, `name : type`: systems writing it join it on the left and those reading it on the
 * right, each port faint where its `public` trait closes it to other modules.
 */
export const drawDeclaration = (drawing: Drawing, declaration: MapNode): MapRow => {
    const access = declaration.public ?? true;
    return row(drawing, "declaration", [
        { text: declaration.name, style: "name" }, { text: " : " }, { text: plain(declaration.type ?? ""), style: "type" },
    ], { left: access === true || access === "write" ? "open" : "closed", right: access === true || access === "read" ? "open" : "closed" }, declaration.id);
};

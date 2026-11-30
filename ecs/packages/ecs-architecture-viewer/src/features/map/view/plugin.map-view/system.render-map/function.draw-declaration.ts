// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * A component's or resource's row, `name : type`: systems writing it join it on the left and those reading it on the
 * right, each port faint where its `public` trait closes it to other modules; one its module doesn't export, its name
 * muted and both ports faint.
 */
export const drawDeclaration = (drawing: Drawing, declaration: MapNode): MapRow => {
    const access = declaration.exported === false ? false : declaration.public ?? true;
    return row(drawing, "declaration", [
        { text: declaration.name, style: declaration.exported === false ? "private" : "name" }, { text: " : " }, { text: plain(declaration.type ?? ""), style: "type" },
    ], { left: access === true || access === "write" ? "open" : "closed", right: access === true || access === "read" ? "open" : "closed" }, declaration.id);
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { MapNote } from "./element.map-note.js";
import { MapTip } from "./element.map-tip.js";

/** The notes' elements by their tag names, as a view defines them. */
export const notesElements: { readonly "map-tip": typeof MapTip; readonly "map-note": typeof MapNote } = { "map-tip": MapTip, "map-note": MapNote };

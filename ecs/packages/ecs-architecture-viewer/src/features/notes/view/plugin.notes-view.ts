// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, type Plugin } from "@adobe/ecs";
import { notesElements } from "../elements/index.js";
import { pin } from "../model/index.js";
import { hover } from "../../related/model/index.js";
import { all, define, entityOf, on, root } from "../../../view/index.js";
import { findNotes } from "./plugin.notes-view/system.find-notes.js";
import { showNote } from "./plugin.notes-view/system.show-note.js";
import { showTip } from "./plugin.notes-view/system.show-tip.js";

/**
 * Notes: the hovered node's doc comment beside it, and, clicked, its note in full until a click elsewhere, Escape or
 * a scroll.
 */
export const notesView: Plugin<typeof root> = {
    systems: [findNotes, showTip, showNote],
    connect: (world, { [root]: page }) => {
        define(notesElements);
        const close = (): void => {
            void world.run(pin, { entity: Entity.none });
            void world.run(hover, { entity: Entity.none });
        };
        addEventListener("scroll", close);
        return all(
            on(page, "map-pin", event => void world.run(pin, { entity: entityOf(event) })),
            on(page, "keydown", event => {
                if (event.key === "Escape") void world.run(pin, { entity: Entity.none });
            }),
            () => removeEventListener("scroll", close),
        );
    },
};

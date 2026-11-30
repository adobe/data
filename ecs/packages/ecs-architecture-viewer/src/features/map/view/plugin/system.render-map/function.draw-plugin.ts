// © 2026 Adobe. MIT License. See /LICENSE for details.
import { pluginLabel, type MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { drawSystems } from "./function.draw-systems.js";
import { part } from "./function.part.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";
import type { RowPart } from "./type.row-part.js";

/** A plugin, headed by its feature and layer: a box of its systems, and what its `connect` does. */
export const drawPlugin = (drawing: Drawing, plugin: MapNode): MapBox => {
    const box = document.createElement("map-box");
    box.variant = "plugin";
    box.append(row(drawing, "heading", [{ text: `${pluginLabel(plugin)} plugin`, style: "tag" }], {}, plugin.id));
    const parts = drawing.childrenOf(plugin.id);
    const systems = parts.filter(each => each.kind === "system");
    if (systems.length > 0) box.append(drawSystems(drawing, systems));
    for (const connect of parts) if (connect.kind === "connect") box.append(drawConnect(drawing, connect));
    return box;
};

/**
 * What a `connect` does: the elements constants it defines elements by, and their tags; the plugins it connects, by feature and layer; and
 * each event it listens for, joined on the left by the elements' events of that name and on the right by the systems
 * its handler runs, with their input's fields.
 */
const drawConnect = (drawing: Drawing, connect: MapNode): MapBox => {
    const box = document.createElement("map-box");
    box.variant = "connect";
    box.append(row(drawing, "heading", [{ text: "connect", style: "tag" }], {}, connect.id));
    const definitions = (connect.defines ?? []).flatMap(id => drawing.byId.get(id) ?? []);
    if (definitions.length > 0) {
        box.append(row(drawing, "text", [{ text: "defines ", style: "muted" }, ...definitions.flatMap((definition): RowPart[] => [
            { text: definition.name, style: "name", id: definition.id },
            ...(definition.tags ?? []).flatMap((id): RowPart[] => {
                const element = drawing.byId.get(id);
                return element === undefined ? [] : [{ text: " " }, { text: `<${element.tag ?? element.name}>`, style: "tag", id: element.id }];
            }),
            { text: " " },
        ])]));
    }
    const connected = (connect.connects ?? []).flatMap(id => drawing.byId.get(id) ?? []);
    if (connected.length > 0) {
        box.append(row(drawing, "text", [{ text: "connects ", style: "muted" }, ...connected.flatMap((plugin, index): RowPart[] => [
            ...index === 0 ? [] : [{ text: ", " }], { text: pluginLabel(plugin), style: "name", id: plugin.id },
        ])]));
    }
    for (const listener of drawing.childrenOf(connect.id)) {
        if (listener.kind !== "listener") continue;
        const runs = (listener.calls ?? []).flatMap((call, index): RowPart[] => {
            const system = drawing.byId.get(call.system);
            const fields = call.fields.flatMap(({ field }, at): RowPart[] => {
                const input = drawing.byId.get(field);
                return [...at === 0 ? [] : [part(", ", "input")], input === undefined ? part(field, "input") : part(input.name, "input", input.id)];
            });
            return [
                ...index === 0 ? [] : [part(", ")],
                system === undefined ? part(call.name ?? call.system.slice(call.system.lastIndexOf("#") + 1), "muted") : part(system.name, "name", system.id),
                ...fields.length === 0 ? [] : [part("({ ", "input"), ...fields, part(" })", "input")],
            ];
        });
        box.append(row(drawing, "listener", [{ text: listener.event ?? listener.name, style: "event" }, ...runs.length === 0 ? [] : [{ text: " → " }, ...runs]], { left: "open", right: "open" }, listener.id));
    }
    return box;
};

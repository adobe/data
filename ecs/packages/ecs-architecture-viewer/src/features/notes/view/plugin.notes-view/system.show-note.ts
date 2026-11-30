// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { loaded, type MapNode, node } from "../../../../model/index.js";
import { surface } from "../../../map/view/index.js";
import { pinned } from "../../model/index.js";
import { note } from "./resource.note.js";

/**
 * Shows the pinned node in full: its file, linked to its line in VS Code where the document names its source folder,
 * its doc comment, what a system's query matches and its code; a system's in the window's bottom right corner, anything else beside the place clicked.
 */
export const showNote: System = System.create({
    readonly: true,
    resources: { changed: [pinned, note], is: [note, surface] },
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ resources, lookup }) => {
    const shown = resources[note], at = resources[pinned];
    const facts = at === null ? undefined : lookup.nodes(at)?.[node];
    if (facts === undefined || facts.file === undefined) {
        shown.note = null;
        return;
    }
    const source = resources[loaded]?.source;
    const line = facts.line ?? 1;
    const href = source === undefined ? null : `vscode://file${encodeURI(`${source.startsWith("/") ? "" : "/"}${source.split("\\").join("/")}/${facts.file}`)}:${line}`;
    shown.corner = facts.kind === "system";
    shown.anchor = resources[surface].pickedPlace?.getBoundingClientRect() ?? null;
    shown.note = { file: facts.file, line, href, doc: facts.doc ?? "", matches: matchesOf(facts), code: codeOf(facts) };
});

/** What a system's query matches, `matches: todo, label, not: done, where …`; empty for none. */
const matchesOf = (facts: MapNode): string => {
    const query = facts.query;
    if (query === undefined) return "";
    const parts = [
        ...query.with.length === 0 ? [] : [query.with.join(", ")],
        ...query.not.length === 0 ? [] : [`not: ${query.not.join(", ")}`],
        ...query.where === true ? ["where …"] : [],
    ];
    return parts.length === 0 ? "" : `matches: ${parts.join(", ")}`;
};

/** A node's code: its source, as the document gives it, or what declares it. */
const codeOf = (facts: MapNode): string => {
    if (facts.source !== undefined) return facts.source;
    switch (facts.kind) {
        case "element": return `class ${facts.name}`;
        case "event": return `"${facts.name}": ${facts.type ?? ""}`;
        default: return facts.type === undefined ? facts.name : `${facts.name}: ${facts.type}`;
    }
};

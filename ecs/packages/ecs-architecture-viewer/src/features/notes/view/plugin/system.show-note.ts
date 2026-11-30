// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import type { CompiledForm } from "@adobe/ecs-architecture";
import { loaded, type MapNode, node } from "../../../../model/index.js";
import { surface } from "../../../map/view/index.js";
import { pinned } from "../../model/index.js";
import { note } from "./resource.note.js";

/**
 * Shows the pinned node in full: its file, linked to its line by the document's template of links to the source, where it has one,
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
    const template = resources[loaded]?.links?.source;
    const line = facts.line ?? 1;
    const href = template === undefined ? null : template.replaceAll("{file}", encodeURI(facts.file)).replaceAll("{line}", String(line));
    shown.corner = facts.kind === "system";
    shown.anchor = resources[surface].pickedPlace?.getBoundingClientRect() ?? null;
    shown.note = { file: facts.file, line, href, doc: facts.doc ?? "", matches: matchesOf(facts), code: codeOf(facts), compiled: formsOf(facts) };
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

/**
 * A system's compiled forms, each under its heading: one it would compile to if declared so says so, and one the world
 * makes when it registers it says why the build can't show it.
 */
const formsOf = (facts: MapNode) => {
    const compiled = facts.compiled;
    if (compiled === undefined) return [];
    const named: readonly { readonly heading: string; readonly form: CompiledForm | undefined }[] = [
        { heading: "JavaScript", form: compiled.js }, { heading: "WebAssembly (WAT)", form: compiled.wasm }, { heading: "WGSL", form: compiled.wgsl },
    ];
    return named.flatMap(({ heading, form }) => form === undefined ? [] : [{
        heading: form.state === "eligible" ? `${heading}, if declared so` : form.state === "registration" ? `${heading}, made when the world registers it` : heading,
        reason: form.state === "compiled" ? "" : form.reason,
        code: form.state === "registration" ? "" : form.code,
        highlight: heading === "JavaScript",
    }]);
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

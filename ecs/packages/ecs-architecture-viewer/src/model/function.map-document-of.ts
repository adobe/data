// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureDocument, ArchitectureNode } from "@adobe/ecs-architecture";
import type { MapDocument } from "./type.map-document.js";
import type { MapNode } from "./type.map-node.js";

/** A document, as `@adobe/ecs-architecture` writes it, as the world takes it: its nodes listed, each with its id. */
export const mapDocumentOf = (document: ArchitectureDocument): MapDocument => ({
    name: document.name,
    ...(document.source === undefined ? {} : { source: document.source }),
    root: document.root,
    nodes: Object.entries(document.nodes).map(([id, each]) => mapNodeOf(id, each)),
});

const mapNodeOf = (id: string, each: ArchitectureNode): MapNode => {
    if (each.kind !== "listener") return { id, ...each };
    const { runs, ...rest } = each;
    return { id, ...rest, calls: runs.map(run => ({ system: run.system, ...(run.name === undefined ? {} : { name: run.name }), fields: Object.entries(run.fields).map(([field, value]) => ({ field, value })) })) };
};

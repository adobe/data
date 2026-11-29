// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index, Query } from "@adobe/ecs";
import { node } from "./component.node.js";
import { nodeId } from "./component.node-id.js";

/** Every node by its id. */
export const byNodeId = Index.create({ key: [nodeId], unique: true, query: Query.create({ with: [node] }) });

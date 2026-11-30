// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { node } from "./component.node.js";
import { sequence } from "./component.sequence.js";

/** Every node, in its document's order. */
export const allNodes = Index.create({ key: [sequence], sorted: true, with: [node] });

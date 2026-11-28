// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index, Query } from "@adobe/ecs";
import { model } from "./component.model.js";
import { source } from "./component.source.js";

/** The models referenced from the library, which saving writes back to their files. */
export const referencedModels = Index.create({ key: [], query: Query.create({ with: [model, source] }) });

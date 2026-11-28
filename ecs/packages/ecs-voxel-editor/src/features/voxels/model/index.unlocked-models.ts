// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index, Query } from "@adobe/ecs";
import { model } from "./component.model.js";
import { sizeUnlocked } from "./component.size-unlocked.js";

/** The models whose size is unlocked. */
export const unlockedModels = Index.create({ key: [], query: Query.create({ with: [model, sizeUnlocked] }) });

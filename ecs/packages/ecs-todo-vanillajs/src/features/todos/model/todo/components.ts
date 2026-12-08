// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { done } from "../persistent.component.done.js";
import { label } from "../persistent.component.label.js";
import { order } from "../persistent.component.order.js";
import { todo } from "../persistent.component.todo.js";

/** What a todo spawns with. */
export const components = [todo, label, done, order] as const satisfies Archetype;

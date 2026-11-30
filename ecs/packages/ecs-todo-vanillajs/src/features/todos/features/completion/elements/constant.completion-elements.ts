// © 2026 Adobe. MIT License. See /LICENSE for details.
import { TodoSummary } from "./element.todo-summary.js";
import { TodoToggleAll } from "./element.todo-toggle-all.js";

/** The completion elements by their tag names, as a view defines them. */
export const completionElements: { readonly "todo-summary": typeof TodoSummary; readonly "todo-toggle-all": typeof TodoToggleAll } = { "todo-summary": TodoSummary, "todo-toggle-all": TodoToggleAll };

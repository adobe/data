// © 2026 Adobe. MIT License. See /LICENSE for details.
import { TodoEntry } from "./element.todo-entry.js";
import { TodoList } from "./element.todo-list.js";
import { TodoRow } from "./element.todo-row.js";

/** The todos elements by their tag names, as a view defines them. */
export const todosElements: { readonly "todo-entry": typeof TodoEntry; readonly "todo-list": typeof TodoList; readonly "todo-row": typeof TodoRow } = { "todo-entry": TodoEntry, "todo-list": TodoList, "todo-row": TodoRow };

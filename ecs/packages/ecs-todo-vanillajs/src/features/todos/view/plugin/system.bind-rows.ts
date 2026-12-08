// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { list } from "./resource.list.js";
import { Todo } from "../../model/index.js";

/** Writes what changed of each todo to its row, where the list shows one. */
export const bindRows: System = System.create({
    readonly: true,
    components: { with: [Todo.todo, Todo.label, Todo.done], changed: [Todo.label, Todo.done] },
    resources: { is: [list] },
}, (item, { resources }) => {
    const element = resources[list].elementOf(item.entity);
    if (element === null) return;
    element.label = item[Todo.label];
    element.done = item[Todo.done];
});

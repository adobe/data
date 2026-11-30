// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { todosElements } from "../elements/index.js";
import { addTodo, deleteTodo, editTodo, moveTodo, toggleTodo } from "../model/index.js";
import { all, define, entityOf, entityOfElement, on, root } from "../../../view/index.js";
import { findList } from "./plugin/system.find-list.js";
import { renderRows } from "./plugin/system.render-rows.js";
import { bindRows } from "./plugin/system.bind-rows.js";
import * as CompletionView from "../features/completion/view/index.js";
import * as FilterView from "../features/filter/view/index.js";
import * as GenerateView from "../features/generate/view/index.js";

/**
 * Todos on the page within the app's root: adding, toggling, editing, deleting and moving them, through its elements' events,
 * and their rows in its list, rendered again as scrolling changes the range it needs and removed once disconnected; with
 * its sub-features' views, filtering, completion and generating, composed in.
 */
export const plugin: Plugin<typeof root> = {
    systems: [findList, renderRows, bindRows, ...FilterView.plugin.systems, ...CompletionView.plugin.systems, ...GenerateView.plugin.systems],
    connect: (world, { [root]: page }) => {
        define(todosElements);
        const element = page.querySelector("todo-list");
        return all(
            ...[FilterView.plugin, CompletionView.plugin, GenerateView.plugin].map(sub => sub.connect?.(world, { [root]: page }) ?? (() => {})),
            on(page, "virtual-range", () => void world.run(renderRows)),
            on(page, "todo-add", event => void world.run(addTodo, { label: event.detail.label })),
            on(page, "todo-toggle", event => void world.run(toggleTodo, { entity: entityOf(event) })),
            on(page, "todo-edit", event => void world.run(editTodo, { entity: entityOf(event), label: event.detail.label })),
            on(page, "todo-delete", event => void world.run(deleteTodo, { entity: entityOf(event) })),
            on(page, "todo-move", event => void world.run(moveTodo, { entity: entityOfElement(event.detail.item), before: entityOfElement(event.detail.before) })),
            () => element?.render(0, [], () => {}),
        );
    },
};

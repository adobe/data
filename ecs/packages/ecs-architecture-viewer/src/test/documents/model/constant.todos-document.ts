// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureDocument } from "@adobe/ecs-architecture";

/**
 * A small app's document, one of each kind of node: a todos feature whose model has `label` and `done` and `addTodo`,
 * which reads nothing and adds both, and `moveTodo`, its input a named type, `Move`; whose elements have
 * `<todo-entry>`, dispatching `todo-add` with a `label`, and `<todo-row>`, its `label` settable; and whose view's plugin
 * renders rows and listens for `todo-add`, running `addTodo` with the event's label, and for `todo-delete`, running a
 * system the document doesn't hold. A test feature holds nothing the app's links reach.
 */
export const todosDocument: ArchitectureDocument = {
    format: 1,
    name: "todos-app",
    source: "/work/todos-app/src",
    root: "folder:.",
    nodes: {
        "folder:.": { kind: "folder", name: "todos-app", module: false, layer: false, order: 0 },
        "folder:features": { kind: "folder", name: "features", parent: "folder:.", module: false, layer: false, order: 0 },
        "folder:features/todos": { kind: "folder", name: "todos", parent: "folder:features", module: false, layer: false, order: 0 },
        "folder:features/todos/model": { kind: "folder", name: "model", parent: "folder:features/todos", module: true, layer: true, order: 0 },
        "folder:features/todos/elements": { kind: "folder", name: "elements", parent: "folder:features/todos", module: true, layer: true, order: 1 },
        "folder:features/todos/view": { kind: "folder", name: "view", parent: "folder:features/todos", module: true, layer: true, order: 2 },
        "folder:test": { kind: "folder", name: "test", parent: "folder:.", module: false, layer: false, order: 1 },
        "folder:test/todos": { kind: "folder", name: "todos", parent: "folder:test", module: false, layer: false, order: 0 },
        "folder:test/todos/model": { kind: "folder", name: "model", parent: "folder:test/todos", module: true, layer: true, order: 0 },
        "component:features/todos/model/component.label.ts#label": {
            kind: "component", name: "label", parent: "folder:features/todos/model", type: "string", public: true,
            doc: "A todo's text.", source: "[label]: { type: string };", file: "features/todos/model/component.label.ts", line: 4,
        },
        "component:features/todos/model/component.done.ts#done": {
            kind: "component", name: "done", parent: "folder:features/todos/model", type: "boolean", public: "read",
            doc: "Whether a todo is done.", source: "[done]: { type: boolean };", file: "features/todos/model/component.done.ts", line: 4,
        },
        "resource:features/todos/model/resource.shown.ts#shown": {
            kind: "resource", name: "shown", parent: "folder:features/todos/model", type: "number", public: true,
            doc: "How many todos are shown.", source: "[shown]: { type: number };", file: "features/todos/model/resource.shown.ts", line: 4,
        },
        "system:features/todos/model/system.add-todo.ts#addTodo": {
            kind: "system", name: "addTodo", parent: "folder:features/todos/model", runs: "system",
            doc: "Adds a todo.", source: "export const addTodo: System<{ readonly label: string }> = System.create({}, () => {});",
            file: "features/todos/model/system.add-todo.ts", line: 6,
            input: ["field:features/todos/model/system.add-todo.ts#addTodo.label"],
            reads: [], writes: [], removes: [],
            adds: ["component:features/todos/model/component.label.ts#label", "component:features/todos/model/component.done.ts#done"],
        },
        "field:features/todos/model/system.add-todo.ts#addTodo.label": {
            kind: "field", name: "label", parent: "system:features/todos/model/system.add-todo.ts#addTodo", type: "string",
            file: "features/todos/model/system.add-todo.ts", line: 6,
        },
        "system:features/todos/model/system.move-todo.ts#moveTodo": {
            kind: "system", name: "moveTodo", parent: "folder:features/todos/model", runs: "system",
            doc: "Moves a todo.", source: "export const moveTodo: System<Move> = System.create({}, () => {});",
            file: "features/todos/model/system.move-todo.ts", line: 8, inputType: "Move", expanded: "{ index: number; by: number }",
            input: ["field:features/todos/model/system.move-todo.ts#moveTodo.index", "field:features/todos/model/system.move-todo.ts#moveTodo.by"],
            reads: [], writes: [], adds: [], removes: [],
        },
        "field:features/todos/model/system.move-todo.ts#moveTodo.index": {
            kind: "field", name: "index", parent: "system:features/todos/model/system.move-todo.ts#moveTodo", type: "number",
            file: "features/todos/model/type.move.ts", line: 3,
        },
        "field:features/todos/model/system.move-todo.ts#moveTodo.by": {
            kind: "field", name: "by", parent: "system:features/todos/model/system.move-todo.ts#moveTodo", type: "number",
            file: "features/todos/model/type.move.ts", line: 4,
        },
        "system:features/todos/model/system.count-shown.ts#countShown": {
            kind: "system", name: "countShown", parent: "folder:features/todos/model", runs: "system",
            doc: "Counts the todos shown.", source: "export const countShown: System = System.create({}, () => {});",
            file: "features/todos/model/system.count-shown.ts", line: 6,
            query: { with: ["label", "done"], not: [], where: false },
            reads: ["component:features/todos/model/component.label.ts#label", "component:features/todos/model/component.done.ts#done"],
            writes: ["resource:features/todos/model/resource.shown.ts#shown"], adds: [], removes: [],
        },
        "element:features/todos/elements/element.todo-entry.ts#TodoEntry": {
            kind: "element", name: "TodoEntry", parent: "folder:features/todos/elements", tag: "todo-entry",
            doc: "The field a new todo is typed into.", file: "features/todos/elements/element.todo-entry.ts", line: 3,
        },
        "event:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add": {
            kind: "event", name: "todo-add", eventName: "todo-add", parent: "element:features/todos/elements/element.todo-entry.ts#TodoEntry",
            type: "CustomEvent<{ readonly label: string }>", fields: ["field:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add.label"],
            file: "features/todos/elements/element.todo-entry.ts", line: 20,
        },
        "field:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add.label": {
            kind: "field", name: "label", parent: "event:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add", type: "string",
            file: "features/todos/elements/element.todo-entry.ts", line: 20,
        },
        "element:features/todos/elements/element.todo-row.ts#TodoRow": {
            kind: "element", name: "TodoRow", parent: "folder:features/todos/elements", tag: "todo-row",
            doc: "A todo's row.", file: "features/todos/elements/element.todo-row.ts", line: 3,
        },
        "property:features/todos/elements/element.todo-row.ts#TodoRow.label": {
            kind: "property", name: "label", parent: "element:features/todos/elements/element.todo-row.ts#TodoRow", type: "string", get: true, set: true,
            file: "features/todos/elements/element.todo-row.ts", line: 8,
        },
        "event:features/todos/elements/element.todo-row.ts#TodoRow.todo-delete": {
            kind: "event", name: "todo-delete", eventName: "todo-delete", parent: "element:features/todos/elements/element.todo-row.ts#TodoRow",
            type: "CustomEvent<null>", file: "features/todos/elements/element.todo-row.ts", line: 30,
        },
        "definitions:features/todos/elements/constant.todos-elements.ts#todosElements": {
            kind: "definitions", name: "todosElements", parent: "folder:features/todos/elements",
            tags: ["element:features/todos/elements/element.todo-entry.ts#TodoEntry", "element:features/todos/elements/element.todo-row.ts#TodoRow"],
            doc: "The todos elements by their tag names.", source: "export const todosElements = { \"todo-entry\": TodoEntry, \"todo-row\": TodoRow };",
            file: "features/todos/elements/constant.todos-elements.ts", line: 5,
        },
        "plugin:features/todos/view/plugin.todos-view.ts#todosView": {
            kind: "plugin", name: "todosView", parent: "folder:features/todos/view",
            doc: "Todos on the page.", source: "export const todosView: Plugin = { systems: [renderRows], connect };",
            file: "features/todos/view/plugin.todos-view.ts", line: 8,
        },
        "system:features/todos/view/plugin.todos-view/system.render-rows.ts#renderRows": {
            kind: "system", name: "renderRows", parent: "plugin:features/todos/view/plugin.todos-view.ts#todosView", runs: "readonly",
            doc: "Renders the rows.", source: "export const renderRows: System = System.create({ readonly: true }, () => {});",
            file: "features/todos/view/plugin.todos-view/system.render-rows.ts", line: 6,
            reads: ["component:features/todos/model/component.label.ts#label", "component:features/todos/model/component.done.ts#done"],
            writes: ["property:features/todos/elements/element.todo-row.ts#TodoRow.label"], adds: [], removes: [],
        },
        "connect:features/todos/view/plugin.todos-view.ts#todosView": {
            kind: "connect", name: "connect", parent: "plugin:features/todos/view/plugin.todos-view.ts#todosView",
            defines: ["definitions:features/todos/elements/constant.todos-elements.ts#todosElements"], connects: [],
            source: "connect: (world, { [root]: page }) => { define(todosElements); }", file: "features/todos/view/plugin.todos-view.ts", line: 10,
        },
        "listener:features/todos/view/plugin.todos-view.ts#todosView.todo-add": {
            kind: "listener", name: "todo-add", parent: "connect:features/todos/view/plugin.todos-view.ts#todosView", event: "todo-add",
            events: ["event:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add"],
            runs: [{
                system: "system:features/todos/model/system.add-todo.ts#addTodo",
                fields: { "field:features/todos/model/system.add-todo.ts#addTodo.label": "field:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add.label" },
            }],
            source: "on(page, \"todo-add\", event => void world.run(addTodo, { label: event.detail.label }))",
            file: "features/todos/view/plugin.todos-view.ts", line: 12,
        },
        "listener:features/todos/view/plugin.todos-view.ts#todosView.todo-delete": {
            kind: "listener", name: "todo-delete", parent: "connect:features/todos/view/plugin.todos-view.ts#todosView", event: "todo-delete",
            events: ["event:features/todos/elements/element.todo-row.ts#TodoRow.todo-delete"],
            runs: [{ system: "system:features/todos/view/plugin.todos-view.ts#deleteTodo", name: "deleteTodo", fields: {} }],
            source: "on(page, \"todo-delete\", event => void world.run(deleteTodo))",
            file: "features/todos/view/plugin.todos-view.ts", line: 13,
        },
    },
};

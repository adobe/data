// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureDocument } from "@adobe/ecs-architecture";

/**
 * A small app's document, one of each kind of node: a todos feature whose model has `label` and `done`, `byDone`, an
 * index of the labelled todos by `done`, `Todo`, the TypeSpace of an archetype of both with its `clear`, and `addTodo`, which reads nothing and adds both, spawning `Todo`, and `moveTodo`, its input a
 * named type, `Move`; whose elements have `<todo-entry>`, dispatching `todo-add` with a `label`, and `<todo-row>`, its
 * `label` settable; and whose view's plugin renders rows, looking up `byDone`, and listens for `todo-add`, running
 * `addTodo` with the event's label, and for `todo-delete`, running a system the document doesn't hold. Its
 * sub-features: completion, whose `toggleAll` reads and writes `done`, whose `<todo-toggle-all>` dispatches
 * `todo-toggle-all`, which runs it, and whose `bindCompletion` reads `done`, watches `byDone` and sets the element's
 * `checked` and its plugin's own `summary`, a resource its module doesn't export; filter, with a `filter` resource; and generate, whose ports, a layer todos hasn't, have `fetchTodos`,
 * reading `filter` and adding `label`. A test feature holds nothing the app's links reach.
 */
export const todosDocument: ArchitectureDocument = {
    format: 1,
    name: "todos-app",
    links: { source: "vscode://file/work/todos-app/src/{file}:{line}" },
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
            kind: "component", name: "label", parent: "folder:features/todos/model", type: "string", public: true, exported: true,
            doc: "A todo's text.", source: "[label]: { type: string };", file: "features/todos/model/component.label.ts", line: 4,
        },
        "component:features/todos/model/component.done.ts#done": {
            kind: "component", name: "done", parent: "folder:features/todos/model", type: "boolean", public: "read", exported: true,
            doc: "Whether a todo is done.", source: "[done]: { type: boolean };", file: "features/todos/model/component.done.ts", line: 4,
        },
        "resource:features/todos/model/resource.shown.ts#shown": {
            kind: "resource", name: "shown", parent: "folder:features/todos/model", type: "number", public: true, exported: true,
            doc: "How many todos are shown.", source: "[shown]: { type: number };", file: "features/todos/model/resource.shown.ts", line: 4,
        },
        "index:features/todos/model/index.by-done.ts#byDone": {
            kind: "index", name: "byDone", parent: "folder:features/todos/model", sorted: true, unique: false, exported: true,
            key: ["component:features/todos/model/component.done.ts#done"], query: { with: ["component:features/todos/model/component.label.ts#label"], not: [] },
            doc: "Todos by whether they're done.", source: "export const byDone = Index.create({ key: [done], sorted: true, with: [label] });",
            file: "features/todos/model/index.by-done.ts", line: 6,
        },
        "folder:features/todos/model/todo": { kind: "folder", name: "todo", parent: "folder:features/todos/model", module: true, layer: false, order: 0 },
        "archetype:features/todos/model/todo/components.ts#components": {
            kind: "archetype", name: "Todo", parent: "folder:features/todos/model/todo", exported: true,
            typeSpace: "folder:features/todos/model/todo", operations: ["system:features/todos/model/todo/clear.ts#clear"],
            members: ["component:features/todos/model/component.label.ts#label", "component:features/todos/model/component.done.ts#done"],
            spawnedBy: ["system:features/todos/model/system.add-todo.ts#addTodo"],
            doc: "What a todo spawns with.", source: "export const components = [label, done] as const satisfies Archetype;", file: "features/todos/model/todo/components.ts", line: 6,
        },
        "system:features/todos/model/todo/clear.ts#clear": {
            kind: "system", name: "clear", parent: "folder:features/todos/model/todo", runs: "system",
            doc: "Deletes every todo.", source: "export const clear: System = System.create({}, () => {});",
            file: "features/todos/model/todo/clear.ts", line: 7, reads: [], writes: [], adds: [], removes: [],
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
        "plugin:features/todos/view/plugin.ts#plugin": {
            kind: "plugin", name: "plugin", parent: "folder:features/todos/view",
            doc: "Todos on the page.", source: "export const plugin: Plugin = { systems: [renderRows], connect };",
            file: "features/todos/view/plugin.ts", line: 8,
        },
        "system:features/todos/view/plugin/system.render-rows.ts#renderRows": {
            kind: "system", name: "renderRows", parent: "plugin:features/todos/view/plugin.ts#plugin", runs: "readonly",
            doc: "Renders the rows.", source: "export const renderRows: System = System.create({ readonly: true }, () => {});",
            file: "features/todos/view/plugin/system.render-rows.ts", line: 6,
            lookups: [{ index: "index:features/todos/model/index.by-done.ts#byDone", changed: false }],
            reads: ["component:features/todos/model/component.label.ts#label", "component:features/todos/model/component.done.ts#done"],
            writes: ["property:features/todos/elements/element.todo-row.ts#TodoRow.label"], adds: [], removes: [],
        },
        "connect:features/todos/view/plugin.ts#plugin": {
            kind: "connect", name: "connect", parent: "plugin:features/todos/view/plugin.ts#plugin",
            defines: ["definitions:features/todos/elements/constant.todos-elements.ts#todosElements"], connects: [],
            source: "connect: (world, { [root]: page }) => { define(todosElements); }", file: "features/todos/view/plugin.ts", line: 10,
        },
        "listener:features/todos/view/plugin.ts#plugin.todo-add": {
            kind: "listener", name: "todo-add", parent: "connect:features/todos/view/plugin.ts#plugin", event: "todo-add",
            events: ["event:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add"],
            runs: [{
                system: "system:features/todos/model/system.add-todo.ts#addTodo",
                fields: { "field:features/todos/model/system.add-todo.ts#addTodo.label": "field:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add.label" },
            }],
            source: "on(page, \"todo-add\", event => void world.run(addTodo, { label: event.detail.label }))",
            file: "features/todos/view/plugin.ts", line: 12,
        },
        "listener:features/todos/view/plugin.ts#plugin.todo-delete": {
            kind: "listener", name: "todo-delete", parent: "connect:features/todos/view/plugin.ts#plugin", event: "todo-delete",
            events: ["event:features/todos/elements/element.todo-row.ts#TodoRow.todo-delete"],
            runs: [{ system: "system:features/todos/view/plugin.ts#deleteTodo", name: "deleteTodo", fields: {} }],
            source: "on(page, \"todo-delete\", event => void world.run(deleteTodo))",
            file: "features/todos/view/plugin.ts", line: 13,
        },
        "folder:features/todos/features": { kind: "folder", name: "features", parent: "folder:features/todos", module: false, layer: false, order: 3 },
        "folder:features/todos/features/completion": { kind: "folder", name: "completion", parent: "folder:features/todos/features", module: false, layer: false, order: 0 },
        "folder:features/todos/features/completion/model": { kind: "folder", name: "model", parent: "folder:features/todos/features/completion", module: true, layer: true, order: 0 },
        "folder:features/todos/features/completion/elements": { kind: "folder", name: "elements", parent: "folder:features/todos/features/completion", module: true, layer: true, order: 1 },
        "folder:features/todos/features/completion/view": { kind: "folder", name: "view", parent: "folder:features/todos/features/completion", module: true, layer: true, order: 2 },
        "system:features/todos/features/completion/model/system.toggle-all.ts#toggleAll": {
            kind: "system", name: "toggleAll", parent: "folder:features/todos/features/completion/model", runs: "system",
            doc: "Marks every todo done, or none.", file: "features/todos/features/completion/model/system.toggle-all.ts", line: 6,
            reads: ["component:features/todos/model/component.done.ts#done"], writes: ["component:features/todos/model/component.done.ts#done"], adds: [], removes: [],
        },
        "element:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll": {
            kind: "element", name: "TodoToggleAll", parent: "folder:features/todos/features/completion/elements", tag: "todo-toggle-all",
            file: "features/todos/features/completion/elements/element.todo-toggle-all.ts", line: 3,
        },
        "property:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll.checked": {
            kind: "property", name: "checked", parent: "element:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll", type: "boolean", get: true, set: true,
            file: "features/todos/features/completion/elements/element.todo-toggle-all.ts", line: 6,
        },
        "event:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll.todo-toggle-all": {
            kind: "event", name: "todo-toggle-all", eventName: "todo-toggle-all", parent: "element:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll",
            type: "CustomEvent<null>", file: "features/todos/features/completion/elements/element.todo-toggle-all.ts", line: 12,
        },
        "plugin:features/todos/features/completion/view/plugin.ts#plugin": {
            kind: "plugin", name: "plugin", parent: "folder:features/todos/features/completion/view",
            file: "features/todos/features/completion/view/plugin.ts", line: 8,
        },
        "resource:features/todos/features/completion/view/plugin/resource.summary.ts#summary": {
            kind: "resource", name: "summary", parent: "folder:features/todos/features/completion/view", type: "string", public: true, exported: false,
            doc: "What the toggle says.", source: "[summary]: { type: string; default: \"\" };",
            file: "features/todos/features/completion/view/plugin/resource.summary.ts", line: 4,
        },
        "system:features/todos/features/completion/view/plugin/system.bind-completion.ts#bindCompletion": {
            kind: "system", name: "bindCompletion", parent: "plugin:features/todos/features/completion/view/plugin.ts#plugin", runs: "readonly",
            file: "features/todos/features/completion/view/plugin/system.bind-completion.ts", line: 6,
            lookups: [{ index: "index:features/todos/model/index.by-done.ts#byDone", changed: true }],
            reads: ["component:features/todos/model/component.done.ts#done"],
            writes: [
                "property:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll.checked",
                "resource:features/todos/features/completion/view/plugin/resource.summary.ts#summary",
            ], adds: [], removes: [],
        },
        "connect:features/todos/features/completion/view/plugin.ts#plugin": {
            kind: "connect", name: "connect", parent: "plugin:features/todos/features/completion/view/plugin.ts#plugin",
            defines: [], connects: [], file: "features/todos/features/completion/view/plugin.ts", line: 10,
        },
        "listener:features/todos/features/completion/view/plugin.ts#plugin.todo-toggle-all": {
            kind: "listener", name: "todo-toggle-all", parent: "connect:features/todos/features/completion/view/plugin.ts#plugin", event: "todo-toggle-all",
            events: ["event:features/todos/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll.todo-toggle-all"],
            runs: [{ system: "system:features/todos/features/completion/model/system.toggle-all.ts#toggleAll", fields: {} }],
            file: "features/todos/features/completion/view/plugin.ts", line: 12,
        },
        "folder:features/todos/features/filter": { kind: "folder", name: "filter", parent: "folder:features/todos/features", module: false, layer: false, order: 1 },
        "folder:features/todos/features/filter/model": { kind: "folder", name: "model", parent: "folder:features/todos/features/filter", module: true, layer: true, order: 0 },
        "resource:features/todos/features/filter/model/resource.filter.ts#filter": {
            kind: "resource", name: "filter", parent: "folder:features/todos/features/filter/model", type: "\"all\" | \"active\" | \"done\"", public: true, exported: true,
            file: "features/todos/features/filter/model/resource.filter.ts", line: 4,
        },
        "folder:features/todos/features/generate": { kind: "folder", name: "generate", parent: "folder:features/todos/features", module: false, layer: false, order: 2 },
        "folder:features/todos/features/generate/ports": { kind: "folder", name: "ports", parent: "folder:features/todos/features/generate", module: true, layer: true, order: 0 },
        "system:features/todos/features/generate/ports/system.fetch-todos.ts#fetchTodos": {
            kind: "system", name: "fetchTodos", parent: "folder:features/todos/features/generate/ports", runs: "system",
            file: "features/todos/features/generate/ports/system.fetch-todos.ts", line: 6,
            reads: ["resource:features/todos/features/filter/model/resource.filter.ts#filter"], writes: [], removes: [],
            adds: ["component:features/todos/model/component.label.ts#label"],
        },
    },
};

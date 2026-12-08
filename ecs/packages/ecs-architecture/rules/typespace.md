---
glob: "**/*.ts"
---
- A TypeSpace is a type and a namespace of one name in `<name>/<name>.ts`: `export type Todo = ...;` and `export * as Todo from "./index.js";`, nothing else. Its `index.ts` re-exports its members, one declaration a file, named `<kind>.<name>.ts` or `<name>.ts`, not prefixed by the type's name: `add`, not `addTodo`.
- Import only `<name>.ts`, `import { Todo } from "./todo/todo.js"`, or the layer index that passes it on (`export * from "./todo/todo.js"`), and reach members as `Todo.add`; never import its `index.ts` or a member's file.
- An archetype is a TypeSpace: `export const components = [todo, label, done] as const satisfies Archetype` in `components.ts`, its type `Archetype.Row<typeof components>`; spawn with `commands.spawn(Todo.components)`.
- A system or index using only one archetype's components, and indexes in its TypeSpace, is a member of that TypeSpace, wherever it was first needed; `check` reports it as `archetype-owns`.
- A component only the TypeSpace's members write is a member, `Todo.done`, `public: "read"` if others read or match by it, `false` if not; one others write, or several archetypes share, stays at the layer root.

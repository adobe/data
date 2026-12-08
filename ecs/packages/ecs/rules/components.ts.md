---
glob: "**/components.ts"
---
- An archetype: `export const components = [title, done] as const satisfies Archetype`, the components an entity spawns with, `commands.spawn(Todo.components)({ ... })`, and a declaration's `with: [...Todo.components]`.
- `Archetype.Row<typeof components>` types a value of each of its components, keyed by component.

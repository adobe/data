---
glob: "**/system.*.ts"
---
- Export it typed as its interface: `export const name: System = System.create(...)`, with type arguments only for input and result (`System<{ readonly amount: number }, Entity>`, `void` for no input).
- The world reaches it only if something in the source lists it: its layer's plugin's `systems`, a composite, or `world.run`/`world.add`; a test doesn't count. A layer's root holds only systems others add, run or order against; the rest are parts of their plugin, in `plugin/`, or of a composite, in `system.<name>/`.
- A model system never names a view system: put the `before`/`after` on the view system, or order both against a phase.
- A changes, exited or entered system is typed `System<never>`, which `run` never takes; compose it with the system making what it reacts to.
- Prefer pure functions and immutable values: change a component or resource by assigning a new value rather than changing an object or array read from one in place, which change filters can't see; handles, such as elements, are the usual exception. Small values are cheap to replace, and the compiler avoids allocating where it can, so mutate for speed only where a benchmark shows the need.
- Never write `Query.create` or `Query.and` in place in a declaration: write its `with`, `not` and `where` there, or spread a query a `query.<name>.ts` exports.

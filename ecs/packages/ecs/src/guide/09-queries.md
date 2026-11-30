# Queries

A *query*, made by `Query.create`, says which entities something applies to: those with every component in `with`,
none in `not`, and each value in `where` matching. A component `where` names is required too. Queries are values:
declare one once, as a module constant, and use it wherever entities are matched.

- [`active`](09-queries.ts#L23) matches entities with `health` and without `frozen`.
- [`red`](09-queries.ts#L24) gives the shared component `team` a whole value, so it matches whole archetypes.
- `Query.and` [combines two](09-queries.ts#L25): their `with` and `not` lists together and both `where`s. It throws
  where they contradict each other, such as one requiring a component the other excludes.

A query whose `where` gives only shared components whole values is an *archetype query*, a `Query`: the world matches it
once per archetype. Any other `where` makes a *row query*, a `RowQuery`, which is tested per entity: a comparison such
as [`{ "<=": 0 }`](09-queries.ts#L31), or for a struct or tuple, some of its members. `Query.and` keeps an archetype
query only when both are.

Systems, lookups, render systems, readonly systems' `tables`, and entered and exited systems take archetype queries,
so they never test rows one by one: [`heal`](09-queries.ts#L27-L29) runs over `activeRed`, leaving the frozen entity
and team 2 alone. A row query is a type error there. Indexes take archetype queries without a `where`, as do lookups
in kernels; a system keeps an index's rows to a shared value with its own query's `where` or its `filter`.
`commands.despawnWhere` takes either kind, as [`bury`](09-queries.ts#L32-L34) does.

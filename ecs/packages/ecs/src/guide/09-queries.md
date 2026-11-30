# Queries

A system says which entities it runs over in its declaration: those with every component in `with`, none in `not`,
and each value in `where` matching. A component `where` names is required too, and the row holds what's required.

- [`heal`](09-queries.ts#L23-L25) runs over entities with `health` and without `frozen`, and gives the shared
  component `team` a whole value, so it matches whole archetypes: it leaves the frozen entity and team 2 alone.

Lookups, indexes, render systems, entered and exited systems, readonly systems' `tables` and `commands.despawnWhere`
take `with`, `not` and `where` the same way, each in its own declaration.

A *query*, made by `Query.create`, names a `with`, `not` and `where` to declare once, as a module constant, and use
wherever entities are matched. A site spreads it into its declaration, beside its own fields.

- [`active`](09-queries.ts#L27) matches entities with `health` and without `frozen`, [`red`](09-queries.ts#L28)
  those of team 1.
- `Query.and` [combines two](09-queries.ts#L29): their `with` and `not` lists together and both `where`s. It throws
  where they contradict each other, such as one requiring a component the other excludes.
- [`count`](09-queries.ts#L31-L33) spreads `activeRed` into its `components`, `{ ...activeRed }`, so it counts what
  `heal` healed.

Where a `where` gives only shared components whole values, it's matched once per archetype, and a query is an
*archetype query*, a `Query`. Any other `where` is tested per entity: a comparison such as
[`{ "<=": 0 }`](09-queries.ts#L35), or for a struct or tuple, some of its members, and a query is a *row query*, a
`RowQuery`. `Query.and` keeps an archetype query only when both are.

Systems, lookups, render systems, readonly systems' `tables`, and entered and exited systems match whole archetypes,
so they never test rows one by one: a `where` comparing rows is a type error there. Indexes take no `where`, nor do
lookups in kernels; a system keeps an index's rows to a shared value with its own `where` or its `filter`.
`commands.despawnWhere` takes either kind of `where`, and a query as it is, as [`bury`](09-queries.ts#L36-L38) does.

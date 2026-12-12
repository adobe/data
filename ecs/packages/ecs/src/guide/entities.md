# Entities, components and archetypes

An *entity* is an id. A *component* is a key whose values entities hold, [declared](entities.ts#L8-L15) in
`Components` as a resource is. A component of `type: true` is a *tag*: an entity has it or doesn't, with no value.

An *archetype* is a list of components declared `as const` at module scope, `satisfies Archetype`, such as
[`Particle`](entities.ts#L17). The build indexes it, and it goes wherever a list of components does. The world
stores entities with the same set of components together. `Archetype.Row<typeof Particle>` holds a value of each of
its components, keyed by component, such as [`launched`](entities.ts#L18).

Systems change which entities exist through `commands`:

- `commands.spawn(components)(values)` [spawns an entity](entities.ts#L20-L23) with those components. A
  component left out of the values, such as the tag, starts at its default.
- `commands.add` and `commands.remove` add and remove components; `commands.despawn` removes the entity. Here
  [`defeat`](entities.ts#L25-L27) removes the tag, so the entity stops being a foe.

A system with `components: { with: [...] }` runs once per entity that has every listed
component, its *row*, which holds those values. `with: [...Particle]` spreads an archetype into a list. Since `defeat`
removed the tag, [the last read](entities.ts#L43) finds no foe and logs nothing. [Queries](queries.md) shows what else a
system matches on.

# Saving chunks

A world split into chunks by a [shared component](03-chunks.ts#L16), `shared: true`, holds each chunk's entities in archetypes of their
own. `snapshot({ world, by, query })` takes the entities of the archetypes an archetype query matches, one whose `where`
holds values of shared components: [`where: { [chunk]: [2, 0] }`](03-chunks.ts#L57) reads chunk 2's archetype whole and
nothing else, so a chunk's snapshot costs what the chunk holds, not the world.

- **Values only:** the query's `where` names shared components, each with a value of its type, which the archetype must
  hold. Naming another component makes a row query, which is a type error and fails the snapshot as data.
- **Unloading:** [`commands.despawnWhere`](03-chunks.ts#L32-L35) with a query of the chunk's coordinates despawns
  its entities by one command, as a snapshot's query takes them.
- **Loading back:** `spawn` puts each entity into the archetype of its saved shared values, so the chunk
  [unloaded and loaded again](03-chunks.ts#L62-L66) is back where it was.
- **Loading what's partly there:** with [`match: [byTree]`](03-chunks.ts#L72), the trees still standing keep their entities and
  only those cut down are spawned again.

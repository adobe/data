# Lookups

A *lookup* reads another entity from a system. It's named in the declaration, `lookup: { enemy: { with, not } }`, and
called from the body, `lookup.enemy(entity)`. It doesn't change which entities the system runs on.

- [The call](lookups.ts#L18-L24) gives the entity's row, or `null` when the entity doesn't match it: it
  lacks a component in `with` or has one in `not`. So the tracker of the frozen statue aims at 0.
- The row holds only what its `with` and `write` list.
- With `changed: [health]`, the row's `changed` says whether those components may have changed since the system last
  ran: [`watch`](lookups.ts#L26-L34) sees `true` on its first run and `false` on the next.

A lookup's `write`, `write: [health]`, names components the row it finds holds writable, each required as `with`
requires it; the rest stay read-only. [`strike`](lookups.ts#L36-L42) gives the ogre's health a new value, whole, as a
row's is written, and passes over the frozen statue. A write marks only that entity's row changed, so `watch` then sees
the ogre's health changed and not the statue's.

A system can't look up components its rows write, nor write through a lookup what its rows read or write, since a
lookup reads and writes other rows while the run writes its own. A system writing through a lookup is ordered as
writing those components in every entity it may find. A lookup through an index writes nothing.

To find entities by value rather than by id, look up through an [index](indexes.md).

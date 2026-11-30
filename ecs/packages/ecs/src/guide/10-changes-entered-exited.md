# Changes, exited and entered systems

An *entered system* runs for each entity that starts matching it: spawned into a match, or moved into one by an added
or removed component or a shared value. It runs once the sync point applied, reading the entity's values as they are
then, so it can acquire what they name outside the world; its commands apply at the next sync point. Added to a world,
it runs once for each entity already matching. [This one](10-changes-entered-exited.ts#L17-L19), made by `System.entered`,
opens each handle.

An *exited system* runs for each entity that stops matching it, whatever the cause: a despawn, a removed component, a
changed shared value, an owner's despawn or the world's disposal. It runs inside the sync point, before it applies, and
reads the entity's values from before, so it can release what they name outside the world, such as GPU buffers and DOM
nodes. [This one](10-changes-entered-exited.ts#L21-L23), made by `System.exited`, closes handles: the despawned entity's and
the one whose `handle` was removed. Both take `with`, `not` and a `where` that may give shared components' values, and
`optional` components their rows read where the entity has them. Entered systems run only on the world's thread.

A *changes system*, made by `System.changes`, sees each sync point's structural changes to the components it watches,
grouped by how entities changed. [`changes.previous` and `changes.next`](10-changes-entered-exited.ts#L40-L45) give a
component's value before and after, `null` where the entity didn't have it: what saving and undo need. It watches what
`watch` names: components, resources, whose writes it sees as `changes.resources`, and traits of your own, every
component and resource declaring one, as each registers, so a list kept by hand never misses a key. Without `watch`,
every component and no resource; `watch: { components: true, resources: [...] }` watches every component and the
resources listed.

Values written to rows aren't structural changes, but a changes system learns that they were written:
[`changes.written`](10-changes-entered-exited.ts#L44) lists the watched components some system, or kernel, assigned
through a row since the last sync point changes systems ran at, such as `size` after [`grow`](10-changes-entered-exited.ts#L33-L35),
and not which entities or values, so a consumer that saves a snapshot knows to save again without reading every row. A
run whose only news is such a write still has a sync point, where they see it. Following them keeps change ticks for
the watched components, so a row assigned costs a little more, a kernel's next to nothing, and nothing while no changes
system watches them.

Changes systems, too, run inside sync points, before they apply. All three run only in a world they're added to, [`world.add(handles)`](10-changes-entered-exited.ts#L51),
from its next sync point on, in runs and ticks alike; adding them doesn't make it tick. `run` doesn't take them, nor a
composite holding one. Pair a release with what creates what it releases in [one composite](10-changes-entered-exited.ts#L47),
so adding one adds both. `before` and `after` order them only with each other; otherwise they run in the order added.

Removing an exited system runs it for every entity it still matches, and `world.dispose()` runs every one added, so
[the last handle](10-changes-entered-exited.ts#L61-L62) closes too.

---
glob: "**/system.*.ts"
---
- Say which entities it reads in its declaration, `components: { with, not, where }`; where several share one, declare a `Query.create` once, as a module constant, and spread it: `components: { ...visible, changed: [done] }`. Define an `Index` only to look up by key, or to read a set from inside another system's body: every structural change updates it.
- A system that only reads is `readonly: true`; `changed: [x]` skips rows whose `x` didn't change, `resources: { is: [r] }` waits for a resource.
- Spawn, despawn, add and remove through `commands`; they apply at the next sync point. Order systems with `before`, `after` and `during`, never by list position.
- A row body allocates nothing: no closures, arrays or objects per row.
- `System.entered` acquires what a component names once an entity starts matching; `System.exited` releases it when the entity stops matching, despawns, the system is removed or the world is disposed; `System.changes` sees each sync point's change set through `changes.previous` and `changes.next`. All three run only while added: list a release beside what creates it, in one `systems` list or composite. `run` takes none of them.

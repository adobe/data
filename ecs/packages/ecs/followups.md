# ecs follow-ups

Open items awaiting a decision or work, by priority: the API is the focus while it's being finalized; then
correctness, then optimization. Remove an item once it's decided or done.

## API changes

- **Trait filters on joined threads:** a readonly system's `changed: [trait]` runs only on the world's thread, which sees
  every thread's stamps; a joined thread's own refuses it. Possible: the thread declares the trait's id with its
  observer, and the world's posting check tests the trait as the world's own runner does.
- **Entered systems on joined threads:** an entered system runs only on the world's thread, after the sync point
  applies; one reading another thread's objects throws at creation, and a joined thread's `add` refuses one. To run
  one where its objects live, the world would list each sync point's starts beside the stops it publishes (the
  entities, and the archetypes they arrived in), and the thread would run them once it replayed that sync point's
  moves, so its rows are as the sync point left them; it would issue no commands, write no resources and look up
  nothing, as an exited system there does, and run for every match when placed or its thread claimed. Ordering with
  exited systems on that thread, and with the world's own, needs deciding.
- **An index with `where`:** `Index.create` takes `with` and `not`, and rejects a `where` naming a component, in types
  and at creation. An index's membership is decided once per archetype id, on the world's thread, on each joined
  thread and in kernels' index readers, and an archetype of shared values is reclaimed and reused for other values
  (`reclaim.ts`), so with `where` every copy would follow the membership log to drop and add archetypes whose values
  changed, and their entries with them. Until then, filter the index's lookups' rows, or look up by entity with a
  `where`.
- **A kernel's lookup with `where`:** the build rejects a kernel whose lookup has a `where`, and a tried kernel's
  body runs as written. Supporting it means filtering WASM directories (`directories.ts`) and workers' lookups
  (`worker.ts`) by each archetype's shared values, again as reclaimed archetypes are reused.
- **Instrumentation:** a later `World.create` options parameter may take instrumentation: timing, failure logs,
  debugging, and what no failure says, a tier that waited for a joined thread and commands that did nothing, which the
  implementation gathers only for its tests (`recorderOf`). Nothing until it's designed.
- **Optional components in GPU kernels:** each dispatch's record could carry a presence word, but WGSL has no
  `undefined` to read where an archetype lacks one, and a GPU kernel can't fail its system for one row; supporting
  them means a presence expression through the WASM and WGSL backends and a GPU semantics for absent reads and writes.
- **Optional groups:** components always present together (in one consumer, a text's four and a path's three) must
  each be tested for `undefined` before building one object. Possible: an optional group, present or absent as a
  whole, narrowed by one test. No consumer is asking for it; record usage before deciding.
- **Iterable lists:** `for (const row of list)` on index lookups' lists, binding each row as the loop reaches it with
  no allocation (the list is its own iterator, reset per loop), lowered by kernels to the indexed loop. `list[i]` and
  array methods stay out: indexing can't bind lazily without a Proxy, and the methods would widen the surface.
- **Readonly systems can't declare `up`**, and `order` can't be combined with `up`, so views as separate entities
   don't work as bindings. Proposal: allow `up` in readonly systems, since it only reads; let `order` take an index over
   the entity a reference names. (from the todo sample)
- **Per-row CPU values in render systems:** a render body's tables are `{ count, bind }`, so it can't draw with a
  per-row object such as a texture's bind group, and a row body can't learn its GPU row. A consumer drawing an image
  per row keeps its own instance buffer, 4,000 draws in 2.1 ms a tick. Possible: tables giving their entities in GPU
  row order. A mesh and material package on `@adobe/ecs-gpu` will need it: a draw per material binds that material's
  textures.
- **Frames in flight:** `run` resolves once its work is submitted, before the GPU finishes it, so a loop on a slow GPU
  queues frames without bound; the particles sample caps them at two with `onSubmittedWorkDone`. Possible: the world's
  loop skips a beat while a set number of submitted frames are unfinished, the number a resource.
- **Pipelines built from a device a body captured go stale** when `gpuDevice` changes: the world rebuilds its own GPU
  objects, and a consumer's must follow `changed: [gpuDevice]`. `System.render`'s and `gpuDevice`'s docs should say so.
- **Descending sorted indexes:** an ordered render reads its index front to back, so a consumer painting back to front
  maps `instance_index` to `ecs_count() - 1u - instance_index`, which costs nothing. Possible: a `descending` option on
  sorted indexes. Not needed until a consumer's profile or readability says so.
- **Computed index keys:** an index keyed on a value computed from a component, such as a struct field
  (`position.x`), instead of only whole components. Two possible forms: `key: [[position, "x"]]` (a field path) or
  `keyOf: value => value.x` (a function). Open questions:
  - how key words are laid out in shared memory;
  - lookups on workers, on joined threads and in kernels (JS and WASM);
  - change tracking that follows the field, not the whole component;
  - whether a function form can run anywhere but the world's thread.
- **Discriminated struct unions:** unions of structs with a number, boolean or string-literal discriminant, stored in
  fixed size (a tag column plus the variants' fields) so they live in shared memory. Today `isStruct`
  (`interface/registry/schemas.ts`) treats every `anyOf` as an object. The work covers row readers and writers,
  narrowing on the tag in the kernel compiler, WGSL layouts, and snapshots. Check first whether the type-level
  `IsStruct` already calls numeric-tagged unions structs while the runtime doesn't.
- **`where` inferred from an early return:** a row body starting `if (row[cell] … ) return;` over shared values could
  give the build a `where` of its own, so the system skips archetypes without one being declared.
- **Predicates over several shared values together:** `filter` takes a predicate per shared component; one taking an
  archetype's values of several, `(values, context) => …`, would express conditions across them, as a cell and a level
  of detail together.
- **`filter` on render systems:** a render system's tables could be culled by predicates of its shared values, as a
  frustum culls chunks; a render system takes `where` values, and its declaration has no `filter`.
- **Shared components as index key parts:** an index could key by an archetype's value per row; filtering by shared
  values is a system's `where` and its `filter`.
- **A lint for an index its system's own query covers** (adobe/data#235): report an `Index.create({ key: [] })`, not
  unique, that one system alone looks up, whose `with` and `not` that system's own already match, and whose
  rows the body only iterates. The repository has no ESLint plugin or configuration yet, so it needs deciding where
  such rules live, and whether it's a rule or a build warning, since the plugin sees every system and index.
- **`despawnWhere` from the build:** a row system whose whole body is `commands.despawn(row.entity)` could be lowered to
  `commands.despawnWhere` of its `with`, `not` and `where`, which keeps its meaning while no command issued before it at its sync point
  changes what they match, as a sync point between them ensures for a system ordered before it; and
  `despawnWhere` on joined threads, through their command rings.
- **A trait key a library declares** (adobe/data#239): the compiler reads a trait's key where an application's module
  makes it with `Symbol()`. A library whose types declare one, `declare const key: unique symbol` in a `.d.ts`, would
  need the compiler to take such a declaration as a key. No library declares one.
- **Resources `spawnTables` sets in a run's changes:** a run asked for its changes reports the resources its systems
  declare they write or reduce into; one a body sets through `commands.spawnTables(tables, { resources })` isn't
  among them.

## Correctness

- **A thread joined at a sync past `2 ** 31` runs no exited systems.** Its `ranThrough` starts at 0 and compares with
  syncs by their difference as an i32, so from sync `2 ** 31` on, `acknowledge` never stores one, and the world's
  `settleStops` may take a block as ran through early (`remote-exited-systems.test.ts`, "run before the index of an
  entity they stopped is reused", fails with the world's ticks started there). Recommended: start `ranThrough`, on both
  sides, at the sync the thread joined at.
- **A system that hasn't run for `2 ** 29` ticks or more may find rows changed that didn't.** Clamping raises ticks
  older than that, and such a system's `lastRun`, as Bevy does; it never misses a change. Recommended: accept.
- **The guide sometimes runs a chapter it's leaving once more.** On CI's runners, about one run in three, going from
  Resources back to Systems framed Resources' run again before Systems' new one (`app.page.test.ts`, "runs a chapter
  shown again once"); it doesn't reproduce locally, even with the page throttled 12 times. The frame is replaced only
  when the shown chapter's `page` changes, and only the address chooses the chapter, so a compile's reply landing
  mid-switch (`receiveCompiled` checks the revision, not whether the chapter is shown) is the likeliest path. The test
  records each frame's address, hash, status and time when it fails. It's skipped on CI until it's hardened; enable it
  there again once it passes reliably.
- **The guide's build-problem test races TypeScript's problem** (`app.page.test.ts`, "shows what the ECS build
  rejects"): it compares the Problems badge's count with the list's as soon as the build's rejection shows, and
  TypeScript's own problem for the same `async` body can land between the two reads (CI: badge 1, list 2). Wait for
  both problems before comparing. Skipped on CI until then.
- **Index lifetime's first count can come before a one-run system is collected** (`indexes.test.ts`, "builds an index
  the first time a system uses it and releases it"): on CI's runners, once, the count taken before the index is built
  still held the one-run `changed` system, its schedule and runner, which the next collection freed (CI: schedules 2,
  then 1). The collector finishes compiles in flight before collecting, so something else holds it a while: find what,
  or take that count once it's settled. Skipped on CI until then.
- **Vitest's module cache keeps the version ids had:** it keys each module's transform by its source, so after this
  package's version changes, tests importing unchanged modules see ids of the old version until
  `node_modules/.vitest-cache` is deleted. Key it by the package's version too, or clear it when the version changes.
- **Transactions, future:** never by default, since they would cost every run. An explicit declarative option on a
  one-off system, making its run all or nothing.

- **Describing systems** (`compiler/describe.ts`, for the guide) lays out only the keys its module declares: a kernel
  reading a key of another module, or looking up through an index, whose key layout the world builds, gets its WASM
  and WGSL only at registration, and a system's thread comes only from its module's declarations. Reading them through
  the build's type converter would close both.

## Optimization

- **Structural changes on the threads lane:** at 1M entities in ecs-benchmark, `DestroyEntities` takes 7.11 ns per
  entity on 16 threads against 2.41 on one, and `RemoveAddComponent` 17 against 4.07. Part of it may be the machine:
  the M4 Max has 12 performance cores and 4 efficiency cores, so a pool of 16 puts work on the slower cores. Measure
  with the pool at 12 and at 1, then profile the threaded sync point (command buffers from many workers, the merge,
  posting moves to workers) for what remains.
- **The interleaved loop's cost gate** (`work.spent > 0.7 × 4 × statements` in `interleavedGroups`) was tuned before
  lanes across whole elements existed; measure it against one row at a time over 1M rows for bodies that mix leaves,
  such as `Vec3.cross`, and loosen it where lanes still win.
- **The JS kernel computes as written,** not at storage precision, so where WASM can't run a kernel's last bits differ
  from WASM's. Rounding each f32 step there with `Math.fround` would make them agree, at its cost in the fallback.
- **Booleans packed into bits:** a fixed-length tuple of booleans (`boolean[]` of 32 flags, say) could take a bit each
  rather than a byte. Before adopting it, measure it against u8 with a microbenchmark over 1M rows × 32 flags, in JS
  and WASM: a read at a constant index, a read at a runtime index, a write, and a count. A single boolean component
  stays a u8: rows sharing a byte would race when workers write neighbouring rows.
- **Narrow integers packed on the GPU:** a storage layout widens each 8 and 16-bit integer to 32 bits. Packing four
  u8s into a u32, read with WGSL's `unpack4xU8` and written with `pack4xU8`, would quarter their GPU memory and
  upload, at the cost of converting on upload and readback.

- **Owner references in bulk spawns:** `spawn tables 1M owner` takes 53 ms against 10 ms for `spawn tables 1M`, and
  `spawn owned 1M` 64 ms. What's left is per row: `commands.spawnTables` places every entity of the tables and finds
  each row's owner among them (about 25 ms at 1M), and the sync point links each holder to its target (about 20 ms),
  random writes into the holder lists. Linking a block whose targets are themselves in it could skip the lists' random
  reads; measure before trying.
- **Structural changes at sync points:** commands naming an archetype's every row, the same `remove`, `add` or
  `despawn` each, apply as blocks (`synchronize.ts`, `blockAt`), and `despawnWhere` empties whole archetypes: 1M,
  `BM_RemoveAddComponent` 41 ns per entity on one thread and 34 on the pool (EnTT 17, Flecs 119),
  `BM_DestroyEntities` 26 and 21 (EnTT 21). What's left is issuing each command and checking each against its row.
  Next: range commands, where a kernel's one command is an unconditional `remove`, `add` of literals or `despawn` of
  `row.entity`: the build issues one command per call for its rows, the worker's included, which plans as a block
  without a check per row. Also, entries' passes trimmed further for conditional commands, which blocks don't take.
- **f64 SIMD for `Vec3` bodies:** automatic kernels' f64x2 lanes run only across dense single-f32 columns, so a body
  over `Vec3` components, as the Kernels chapter's `move`, runs in WASM a row at a time. Measure lanes within a row's leaves.
- Index step 5 items.
- Starting the pool for large index builds.
- `order` on workers.
- Chromium timer clamps.
- The `transfer` cost: compare its changes by `transfer small bitmaps`, since moving large bitmaps varies twofold
  in the browser.
- The perf.md "Next" items.

## External utilities

- **Persistence, next:** `@adobe/ecs-persistence` saves, loads and copies whole snapshots.
  - **Predicates in tables and snapshots:** their queries' `where` takes values only, and they have no `filter`. A
    system's `filter` predicates read resources the
    build infers from its declaration written in place, which a snapshot's system, made at runtime from its input,
    doesn't have; a predicate there would read what the build can't follow. Possible: predicates reading no
    resources, or resources the caller names.
  - **Incremental saves:** changes systems watching the trait a snapshot is taken by (`watch` by trait, above)
    would give autosaves and deltas.
  - **Choosing keys by their other traits:** a snapshot could take `with` and `not` over other traits a key's
    declaration carries, as a system's query does over components, to leave out, say, what's transient.
  - **Migrations:** a snapshot holds each component's schema, and a load refuses one that differs; a declared
    migration could read the old schema's values instead.
  - **Tables on joined threads:** a joined thread refuses a readonly system reading tables.
  - **Layouts across versions:** a snapshot's bytes are checked by schema and stride; a layout placing a schema's
    fields differently in another version of the ECS would load wrongly. Possible: a layout's signature in the format.
- **Matching many entities:** a merge of 1M, each matched, takes about 440 ms (vitest; 370 ms bundled). Keys are
  found by their bytes, under 150 ms of it; most of the rest is the
  `ReadonlyMap` of 1M entities `commands.spawnTables` takes as `existing`, about 65 ms to build, and spawnTables'
  reads of it. Entities given by columns would avoid the map, but that changes `spawnTables`' interface.
- **A test helper awaiting the next tick.** Tests watch `clock` with a readonly system today; a helper in
  `src/observe` would do it (from the todo sample).

## Publishing as adobe/ecs

Once this repository is public as `adobe/ecs`:

- **Pages:** GitHub serves an Adobe repository's site at `adobe.github.io/ecs/`, which redirects to
  `opensource.adobe.com/ecs/`. That domain is Adobe's own CDN, which forwards only the project paths on its allowlist
  to GitHub Pages and answers 404 itself for the rest (`server: Varnish`; over `http://` it redirects to
  `developer.adobe.com/open/…`). Ask Adobe's Open Source Office (Grp-opensourceoffice@adobe.com) to route `/ecs/` as
  it routes `/spectrum-web-components/`. To check a deploy before that's done, ask a GitHub Pages server directly:
  `curl -sk --resolve opensource.adobe.com:443:185.199.108.153 https://opensource.adobe.com/ecs/`.
- **The deploy workflow** runs once the repository is public: enable Pages with GitHub Actions as its source.
- **Site paths:** packages publish to `ecs/` and `ecs/samples/` so adobe/data's copy can share its site; on this
  repository's own site they become `/ecs/ecs/`. Once adobe/data no longer hosts the copy, publish the API reference
  and the samples at the site's own paths and update the root README's relative links.
- **Links:** `packages/ecs/README.md` links the guide and API reference at `opensource.adobe.com/data/ecs/`; point them
  at this repository's site.
- **adobe/data's copy:** remove `ecs/` and its workspace entries and overrides there, and stop syncing.
- **CI:** hosted runners work once public; tests needing a GPU skip there (`CI` set), so a local run still covers them.
- **npm:** publish `@adobe/ecs` from here, `private` and versions as they are.

## Decisions awaiting confirmation

- **An index lookup's `changed: true` is a change filter,** as a resource in `changed` is: when the index changed every
  row passes, and otherwise rows pass by the system's other change filters, so with `components.changed` it runs the
  rows that changed even while the index didn't. Only a system whose change filters are all such indexes, with no
  `up`, is skipped before its body, keeping its `lastRun`. The alternative, a condition, would run no row while the
  index is unchanged, whatever else changed. Recommended: accept.

- **Re-adding a readonly system:** a re-added readonly system runs from the next pass, even for a run already queued,
  while a first add waits for registration. Recommended: accept.
- **Indexes without ids on joined threads:** they work there, and the documentation requires ids only on keys. Recommended: accept.
- **Factories after dispose:** the factories give no first value. Recommended: accept.
- **Factory failure labels are numbered.** Recommended: accept.
- **Factory read gaps:**
  - a cold resource read costs 0.875 µs against 0.54–0.58 µs before;
  - "1K entities, one changed" costs 29.7 µs against 25.8 µs.

  Recommended: accept both, since single-entity observing is for debugging.
- **The cadence benchmarks report the mean of the middle half of ticks** rather than the median, because chromium's
  timer steps are about one tick long.
- **Filtering in the todo sample:** it writes `hidden` on each row (about 2 ms of script at 10K) rather than setting one
  attribute on the list and hiding rows with CSS. The attribute version is slower once laid out (25 ms against 17 ms
  at 10K) and puts the filter's meaning in the list element.
- **Out of band is `reportError`, or an uncaught exception:** browsers and their workers log and dispatch it as an
  `error` event a page can handle; node has no `reportError`, so a thread there crashes unless it handles
  `uncaughtException`, as for any uncaught error. A joined node worker's failures are reported on the world's thread,
  so they don't end the worker. Recommended: accept.
- **Reported again after recovering:** a system is reported once while it keeps failing, and again once a tick or pass
  ran its body without its failing, conditions and change filters skipping it changing nothing; a changes or exited system once a
  tick's sync points ran it without its failing; an index once a tick found no conflict in it; GPU work once a run of
  its system gave its scopes no error. Joined threads tell the world only of
  failures, so their readonly systems are reported once per placement and their exited systems once. Recommended: accept.
- **What's no failure and isn't public:** commands that did nothing and tiers that waited for a joined thread are
  gathered only for the implementation's tests. Recommended: accept, until instrumentation is designed.
- **What fails a run and what's out of band:** a run rejects for its systems, changes and exited systems included, its tails, its joined
  threads gone, its unique indexes' conflicts, those its readonly pass found included, and its own readonly systems,
  those on joined threads included; what those added throw, GPU errors, which
  come after the run, and kernels failing to load on the pool after it are out of band. A joined thread's `run` of its
  own readonly system rejects with what it threw there, its own `Error`, and a `run` of several of them resolves to
  nothing. Recommended: accept.
- **The rejection's shape:** one failure's `Error`, `System "label" (id) failed: message` with what was thrown as its
  `cause`; several, an `AggregateError` of them; systems skipped after a failed tier named in the message. A joined
  thread gets only the message. No contract. Recommended: accept.
- **A `share` that fails is an unhandled rejection when nothing handles it,** as a run's is: a refused claim, a dispose
  while the thread joins, a port shared again while its thread lives, or that thread gone first, one leaving on the
  turn its join resolved included. Recommended: accept.
- **`share` covers readonly systems added before awaiting anything else after `join`:** the joined thread says it's
  ready on its next turn of the event loop. One added after an import or a fetch reaches the runs after its add arrived;
  an idle rule covering those would wait an unbounded number of turns. Recommended: accept, as documented.
- **A node `MessagePort` already closed** is told by `hasRef()` false once a message listener is set, since its
  `close` came before any listener: a port a consumer `unref`'d before sharing or joining through it would read as
  closed. Recommended: accept.
- **Recovery of a reported row system** needs its body to have run on a row: worked out when a reported system's
  recovery is checked, from what its change filters pass since its last run's tick, so a write later in the same tick
  to a row it filters on counts as passed. Recommended: accept; exact counting would cost each run.
- **An unawaited failing run is an unhandled rejection,** whatever follows it: the queue chains a promise of its own,
  which never handles the one `run` returned, at about 40 ns a run against chaining on it (`run idle` +42 ns, perf.md). Recommended:
  accept.
- **A body returns no promise** (decided by the coordinator): a `PromiseLike` return type, or one declared exactly
  `unknown` or `object`, which may hide one, is a type error in `System.create` and `System.render`; at runtime a
  thenable a per-run, row or render body returned fails its system at once, never awaited, so no body holds the
  world's runs. Types can't tell a body returning `any`, a body typed `any`, nor an async function typed as returning
  `void`; the runtime check covers those. The build refuses `async` row bodies.
- **A world's run of its readonly system on a joined thread** waits for it to run there, resolving to its value as
  structured clone, or rejecting with what it threw there, which isn't reported out of band; a value that can't be
  posted fails it. A post owed to it that the thread gives back while the run waits is posted again at once.
  Recommended: accept.
- **Only the value a run resolves to is kept or posted:** composites' and ticks' members return values that are never
  held, cloned or posted, unpostable ones included. Recommended: accept.
- **Nothing is reported once a world is disposed,** that is once its dispose ran, after the runs queued before it, which report what failed in them; GPU errors and a tick's tails settling after it included; and
  ticks running while a joined thread leaves report its systems' `"thread"` failures, once each. Recommended: accept.
- **The factories' own runs** rethrow their rejections out of band; what their systems added to the world throw the
  world reports itself, labeled by the factory's shape. Recommended: accept, since the factories are for tests and
  debugging.
- **Strings live in shared memory and have no thread:** any string, a union of string literals, and either with
  `null`, which is handle 0. A `thread` on one is rejected in types and at registration. Recommended: accept.
- **Records only while a thread may read them:** the world's thread holds string values as objects, and keeps records
  from the first `share` until the last thread is gone, so a world with no joined thread pays nothing for them (`string
  read 10K` 2.78 ns a row, as `object read 10K`; `string write 10K` 19.5 ns against 21). Recommended: accept.
- **Writing strings with a joined thread costs a record each:** `string write 10K joined` 127 ns a row, most of it
  flattening the new string to copy its code units; `TextEncoder.encodeInto` and copies through scratch measured the
  same. Recommended: accept; revisit with writes encoded lazily, at the next point a joined thread could read them.
- **Only the world's thread writes strings:** a system placed on a joined thread that writes one is rejected, and a
  command there gives one only its start. Recommended: accept for now; a joined thread's writes would need records
  allocated there, through the arena's top in shared memory.
- **Kernels don't read strings yet,** by type and check, and **an index keyed by strings is looked up only on the
  world's thread,** which keeps it by values. Recommended: accept for now; kernels would need the records' code units
  compared in the compiler, and joined lookups an index of interned records.
- **A readonly system on a joined thread that reads a string resource doesn't post copies of its resources:** nothing
  waits for such posts, and a handle there could outlive its record, so it posts as row systems do. Recommended: accept.


# ecs-architecture-viewer follow-ups

Open items awaiting a decision or work. Remove an item once it's decided or done.

## Controls

- **Private toggle:** a "private" toggle in the top bar, off by default, hiding data a module doesn't export (private
  components, resources and indexes, and later private archetypes such as those declared in a system's file).
- **Legend:** the kinds of line (reads, writes, adds, removes, deletes, indexes, reads and watches an index, fires,
  calls), shown on demand from the top bar.

## What the map shows

- **Systems by how they run:** the systems box split under sub-headings: plain, readonly, kernel, GPU kernel, render,
  entered, exited, changes.
- **When a system runs:** only a watched index shows it now. Change filters (`changed: [x]`), `resources: { is, not }`,
  entered and exited systems, and `before`/`after` order could mark the links that trigger a run and add a "runs when"
  line to the system's pinned note.
- **How a system compiles:** its JS, WASM and WGSL in its pinned note, as the guide shows them, from the build's
  description of the system (see `ecs-architecture`'s follow-ups: `Compiler.describe`).
- **The UI by its structure:** a view of the app through its elements, a panel containing the filter inside it,
  recursively, to find a feature by where it shows.

## Routing

- **Tests skipped in CI:** in CI's Linux Chromium, the voxel editor's clearance test fails (a horizontal track runs
  about 3px from other nets' runs, under the 5px pitch, as Linux's fonts lay the map out differently) and the zoom
  tests see no redraw after a zoom. Both are skipped when `CI` is set (`inject("ci")`). Tracks fit between a
  pinned run off their spacing, which may be what CI saw. To settle them, run the browser tests locally in a
  Linux-equivalent browser (e.g. Playwright's Linux Chromium in a container, as CI runs it), find what the Linux
  browser reports on a zoom, and remove the skips.

- **Shorter detours:** links from a model and from a view's `connect` can run all the way around a feature group;
  the router should prefer nearer gaps between layers, narrowing those bundles.
- **Performance:** the voxel editor's links take about 560 ms to draw on a fold, over half of it the router's search,
  three passes as gaps widen (README, "Routing performance"). Its estimate of a path's length ignores what's in the
  way, so it rules out every path only a little longer than a straight one; an exact estimate pops a sixth as many
  states but costs more to find than it saves. An estimate from the modules' walls only, over a grid of their
  corners, or a router keeping its search across passes and repairing it where a widening moved the grid (as LPA*
  does), may pay. Neither keeps every tie the search breaks today, so the routes' checksums would change, their bends
  and lengths the same.
- **A corridor no widening serves:** below the voxel editor's `view` module, last in its column, the tracks of a
  corridor running on under the heading of the feature beside it need 268 px more, which no gap the router widens
  gives them: the widening is taken back, and they stay squeezed. Moving the heading down, the feature's margin above
  it in its row, gives them the room, but lays the map out so that its links cross more.


## Tests

- **Flaky on CI:** notes' "keeps the pinned node's places tinted and its links hot and flowing…" fails now and then on
  CI, on what the pointer's hover leaves tinted (`byDone`'s row tinted or not as the pointer moves). It's skipped on
  CI until it's hardened; it runs locally.

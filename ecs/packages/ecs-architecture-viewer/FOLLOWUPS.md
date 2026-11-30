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
  about 3px from other nets' runs, under the 5px pitch: Linux's fonts lay the map out differently, and horizontal
  corridors don't widen as vertical ones do) and the zoom tests see no redraw after a zoom. Both are skipped when `CI`
  is set (`inject("ci")`). To fix them correctly, run the browser tests locally in a Linux-equivalent browser (e.g.
  Playwright's Linux Chromium in a container, as CI runs it), widen horizontal corridors, find what the Linux browser
  reports on a zoom, and remove the skips.

- **Shorter detours:** links from a model and from a view's `connect` can run all the way around a feature group;
  the router should prefer nearer gaps between layers, narrowing those bundles.
- **Performance:** the voxel editor's map takes about 2.3 seconds to route, mostly the router running again as gaps
  widen and the pass that reduces crossings. It runs only when the layout changes, but could be faster: route only
  the links a widened gap moves, cache routes by their ends, and count crossings incrementally.

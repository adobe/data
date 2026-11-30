# @adobe/ecs-architecture-viewer

A viewer for the documents `@adobe/ecs-architecture` writes of an `@adobe/ecs` app: its folders, its components and
resources, its systems, its custom elements and its plugins, and the links between them. It's an app on `@adobe/ecs`
itself, following the architecture standard, so `ecs-architecture map` draws it too: its build writes its own map to
`dist/architecture/`, which the site publishes, and which no app's map copies, as a map copies only the files at the top
of `dist`.

## Using it

An app installs it as a devDependency beside `@adobe/ecs-architecture`, whose `Architecture.plugin()` in its Vite config
shows the map at `/architecture/` on the dev server and writes it in `dist/architecture/` with every build. Without
Vite, it runs `ecs-architecture map`, as its `architecture` script:

```json
"scripts": { "architecture": "ecs-architecture map" },
"devDependencies": { "@adobe/ecs-architecture": "^0.7.0", "@adobe/ecs-architecture-viewer": "^0.1.0" }
```

That writes `dist/architecture/`: this package's built files, `index.html`, `viewer.js`, `viewer.css` and
`viewer-worker.js` (the ECS's worker script, which the viewer never starts), and `map.js`, giving the app's document:

```js
globalThis.architectureMap = { "format": 1, "name": "my-app", "links": { "source": "vscode://file/abs/my-app/src/{file}:{line}" }, "root": "folder:.", "nodes": { /* ... */ } };
```

The page loads both as classic scripts, so `dist/architecture/index.html` opens from disk. With `?map=<url>` in its
address it loads the JSON at that url instead.

## Its address

The page's query holds the view shown, so reloading or sharing the address shows it again. Folders are named by their
path from the source folder, each list comma-separated:

| Parameter | Holds | Example |
|---|---|---|
| `focus` | the folder shown alone | `focus=features/todos` |
| `open` | the features whose sub-features are expanded | `open=features/todos,features/todos/features/completion` |
| `closed` | the layers folded by their toggle | `closed=elements,view` |
| `fold` | the folders opened or folded against their default; `<module>/*`, the modules inside a module | `fold=features/main/view,features/todos/model/*` |

What names nothing in the document is ignored, and `map` and any other parameter stay as they are. Showing a folder
alone adds an entry to the history, so Back leaves it; every other change replaces the current entry.

## The document

`@adobe/ecs-architecture`'s `ArchitectureDocument`, format 1: `name`, `links`, whose `source` is the url template
of links to the source, `{file}` and `{line}` standing for a node's, `root`, the root folder's id, and `nodes`, every node by its id, `<kind>:<where>`. Every node has its `kind`,
`name`, `parent` (but the root), and where the source declares it: `file`, `line`, `doc`, `source`. Its kinds:
`folder`; `component` and `resource`, with `type`, `public` and `exported`; `index`, with its `key`, its `query`'s `with` and
`not`, `sorted`, `unique` and `exported`; `archetype`, with its components, `members`, in order, the systems
spawning it, `spawnedBy`, and `exported`; `system`, with `runs`, `query`, `lookups` (each an index, `changed` where it
watches it), `group`, `inputType`,
`input` (its fields), the nodes it `reads`, `writes`, `adds`, `removes` and `deletes`, despawning them, and what it
`compiled` to; `element`, with its `property` and `event`
nodes; `field`, of a system's input or an event's detail; `plugin`; `connect`, with what it `defines` and `connects`;
`definitions`; and `listener`, with the systems it `runs`. A type naming an object type of the app has its
expansion, `expanded`.

## Developing it

`pnpm dev` serves the viewer with the todo sample's document, from `../ecs-todo-vanillajs/dist/architecture.json`, as
its `map.js`; `?map=/maps/<package>.json` loads any sibling package's, such as `?map=/maps/ecs-voxel-editor.json`.
Write a package's document with `pnpm exec ecs-architecture map --json` in it. `pnpm build` writes `dist/`;
`pnpm run architecture` draws the viewer itself, in `dist/architecture/`.

## What it shows

- **Types** show as written, without `readonly`. A type named, `System<Range>` or `CustomEvent<Range>`, shows by its
  name; resting on the name of what it types shows what it names, `Range = { start: number; end: number }`, in the tip. A listener running a
  system the document doesn't hold shows it by name.
- **Folders** flow left to right in their order, a feature's layers stacked top to bottom. Groups are dashed and open;
  modules are boxes, open where they show anything of their own, the modules inside them folded away. Only a folder
  with something shown inside has a caret and opens.
- **Layer toggles**, beside the title, one per layer the document has, model, ports, elements and view first: each
  folds or opens every folder of its layer at once, forgetting the folds of that layer opened or folded one by one.
  Folding elements and view leaves the models to read.
- **Features** show their own layers; their sub-features, the features in their `features/` folder, are collapsed and
  not drawn. A feature with sub-features has a button (⊞, on its heading) expanding them, each with its own collapsed.
  What's in a collapsed sub-feature shows as the same-named layer of the nearest feature shown, or that feature where it
  has no such layer: its links end on that layer's border, a link within the layer isn't drawn, and links that now share
  both ends are drawn as one.
- **A module's interface:** one column, top to bottom: a box of its components, one of its archetypes, one of its resources and one of its
  indexes, its elements, a box of its systems, and its plugins. Each group box has a small muted
  heading naming it, shows only when it holds something, and lists its items by name. Rows are `name : type`, every other one striped across
  its box, so a short row reads across to its port; an index's, teal, `byDoneInOrder : [done, order] sorted of todo`,
  its key, `sorted` or `unique`, and what its query matches; an archetype's, `Todo : todo, label, done, order`, its
  components in order, without ports, as no link reaches it; a system's, `name(input)`, a named input type by its
  name, `addRange(Range)`, else its fields, `addTodo({ label: string })`, then a small badge for each form the build compiles it to, `JS`, `WASM`
  and `GPU` (a JS kernel, a WASM kernel, a WGSL compute shader), its tooltip saying what runs it; a component's or resource's ports are faint where its `public` trait closes them to other modules. Data its module
  doesn't export, its internals' or a plugin's own, shows in its module's data like the rest, its name muted and italic and
  its ports faint. An element lists its properties, joined where
  they may be set and read, and its events. A plugin, headed by its feature and layer, `todos view plugin`, holds a box of its systems and its `connect`: the elements constants it
  defines elements by, the plugins it connects, each by feature and layer, and each event it listens for and the systems it runs.
- **Links** run at 90 degrees around the boxes: reads blue, writes black, adds green, removes and deletes red, what an index is built from
  reaching it dashed teal, a system looking up an index teal and one watching it, running as its entries change, thick teal, an event
  reaching a listener dotted orange, a listener running a system dashed orange, and a link a `public` trait doesn't
  allow red and dashed. Everything takes its links in on its left and sends them out on its right: data is written,
  and deleted, on the left and read on the right; an index is built on the left and looked up on the right; a system reads, and is run, on the left, and writes on the right; an event leaves on the right;
  a listener hears its event on the left and runs its systems on the right. A link leaves going right and arrives going
  right. A link takes the fewest bends it can, then the shortest way. Links running the same way side by side are 5 pixels
  apart, down and across, crossing each other as little as they can, those of one kind from one port on one line; a gap
  too narrow for them widens. A link between two things in one layer stays
  inside it. One crossing a layer's border passes through a port on it: an input on its left border, an output on its
  right, one per thing inside, level with it where nothing inside is in the way, else on the line just past what is
  that its links run on best, and runs outside every layer between, between the dashed borders around them. Where a
  layer is folded, or an end is hidden in it, the end joins the layer's one port on that side, level with its heading.
  The pointer on a link shows, a moment after, a small tip beside it saying what the link nearest it is, `toggleTodo writes
  done`, `byDoneInOrder indexes done`, `bindCompletion watches byDoneInOrder — runs when its entries change`, `todo-add fires → todos view todo-add listener`, `todos view todo-add listener calls addTodo`, each once.
- **Hovering** anything tints the background, hot pink fading in and out, of every place showing it or what it's related to: what it refers
  to, what refers to it, an archetype's components and the systems spawning it, and, for a field a listener gives a system's input, the event's field it's given. Its links
  are drawn thick, in front, their dashes marching from source to target to show which way data flows; hovering a line brings forward that one link alone, the nearest to the pointer. A layer hiding a related node is
  faintly tinted too. Resting on its name, a moment or at once after another's, shows its doc comment beside it, a
  slightly translucent tip that never takes the pointer.
- **Clicking** pins its note: its file, linked to its line in VS Code, its doc comment and its code; a system's, with what its query matches,
  `matches: todo, label, done`, above its code, then each form it compiles to under its heading, JavaScript (highlighted),
  WebAssembly (WAT) and WGSL, one it would compile to if declared so, or the world makes only when it registers it, saying
  why. The note docks in the window's bottom right corner, fixed as the page scrolls, translucent over a light blur and
  below the header. What's pinned stays in focus: its places and its related places stay tinted and its links hot, in
  front and flowing, wherever the pointer goes; hovering something else shows its own over them, while lines under the
  pointer are left as they are, with no tip, but for its own, which show theirs; names still show their doc comments. Its close button (×),
  a click elsewhere or Escape unpins it; clicking another pinnable thing pins that instead.
- **A folder's button** (⤢, on its heading) shows it alone. What its links reach outside it are stubs, `name in
  folder`: what they leave on its left, what they enter on its right. The trail above leads back out. A feature shown
  alone has its sub-features collapsed until expanded.

## How it's built

`src/` follows the architecture standard, as `../ecs-todo-vanillajs` does:

```
model/            the foundation: a document held as entities, one per node
view/             the foundation of the DOM: the app's root, attach and entityOf, on, all, define
features/
    map/          model: focus, expansion, folds, where each node shows, what a folder's links reach outside it; elements: <architecture-map>,
                  <map-folder>, <map-box>, <map-row>; view: drawing the map; ports: loading the document, the address
    links/        elements: <map-links>; view: routing and drawing the links, the hovered node's in front
    related/      model: hover, and what's related to what's pinned and hovered; view: tinting it
    notes/        model: pin; elements: <map-tip>, <map-note>; view: tips and notes
    main/view/    the page's entry and createApp
test/             documents/model, a small document; maps/view, a world showing one
```

- **The document as entities.** `mapDocumentOf` lists a document's nodes, and `loadDocument` spawns each as an entity:
  its id (`nodeId`), its facts (`node`), its place in the document (`sequence`), the entity holding it (`parent`, an
  owner reference) and its `neighbours`, the entities it refers to or that refer to it, and the field a listener gives
  a system's input and the event field it's given. Indexes find a node by id (`byNodeId`) and list them in order
  (`allNodes`). Resources hold what the views show: `loaded`, `focus`, `expanded`, `closedLayers`, `toggledFolds`,
  `shownPlaces`, `folds`, `hovered`, `pinned` and `related`.
- **Systems do the work.** `hover`, `pin`, `focusFolder`, `toggleFeature`, `toggleLayer` and `toggleFold` are the
  model's, run by the views' `connect`s from their elements' events; `relate`, in `RelatedModel.plugin`, keeps `related`,
  the pinned and hovered nodes and their neighbours, as either changes; `placeNodes`, in `MapModel.plugin`, keeps `shownPlaces`
  as the document, focus or expansion changes: each node's place, itself or the layer it's hidden in, and the layer
  holding that place; `foldFolders` keeps `folds`, whether each fold has anything inside and is open. `MapPorts.plugin` runs
  `showView` with the view the address names, as the document loads and as the history moves, and its `writeLocation`
  writes the view back to the address.
  `renderMap` draws the map as they change, leaving out what's hidden, attaching each place to its node and
  listing it in `places`; `drawLinks` routes and draws the links as `places` or `layout` changes, a folder opening or
  folding; `heatLinks`, heating the pinned and hovered nodes' links, `tintRelated`, `showTip` and `showNote` follow `hovered`, `related` and `pinned`.
- **Elements know nothing of the ECS.** They take properties and dispatch events: `map-hover` and `map-pin` from the
  place under the pointer, `note-close` from a note's close button, `folder-focus`, `folder-toggle`, `feature-expand`, `map-crumb` and `layer-toggle`.
- **Routing.** `segmentsOf` splits each link at the borders of the layers holding its ends, from `shownPlaces`, and
  places their ports, a port of a thing with something in its way on the lane, of those `lanesOf` gives, its links take
  with fewest bends; `createRouter` routes each segment with A* on a grid of the lines just outside every box, on each
  layer's midlines inside it, halfway across the gutters between its border and what it holds, and 20 pixels outside
  it, half again the step between nested folders' borders; a layer's borders are walls: a segment within a layer stays
  in it, running beside what it holds only on the midlines, and one between layers stays out of them, running no
  nearer a layer than those 20 pixels but straight across to or from its ports, and 4 pixels off the groups' dashed
  borders, so between them, not on them. `clearancesOf` sets how far each run keeps off the borders it runs alongside,
  across as well as down: 6 pixels off the group boxes in a layer, plugins and connects too, and where two group boxes
  or two layers face each other closer than both their clearances and two margins more, on the gap's midline. Every
  box, plugins and connects too, is in a link's way but on its leg straight out of or into a row it holds, and so is
  the docked header where it rests, the map starting far enough below it for a link to run between them. The
  area the links are drawn on reaches 24 pixels past the farthest, so the page scrolls to each. Links are drawn again as the page zooms, the window resizes or a font loads, from
  positions kept as measured, in fractions of a pixel, so every end meets its port at any zoom. It runs straight out of its end to the line just outside the boxes holding
  it, `exitOf`, on to the layer's midline where nothing is between; it leaves going right, up or down, and arrives
  going right, up or down, a bend more where it then turns right into its end. It takes the fewest bends, then the
  shortest: a bend costs more than any path's length, and the estimate, the fewest bends and the distance left with the
  way straight on checked, never more than the rest costs, so the path found is the cheapest. Each path is found once
  a drawing.
- **Tracks.** Once routed, links sharing a corridor are drawn side by side rather than on one line. Each straight run,
  down and across, lies in a corridor: the free span between the nearest borders either side after their
  clearances, `facesOf` and `spanOf`, or `margin` off each side of a narrow gap. A link's first and last runs, out of
  and into its rows, and any through a port are pinned where they are. Links of one kind from one port are a net,
  `netOf`, sharing a track along their common trunk; runs on one line whose spans overlap share a corridor,
  `trackRuns`, and its nets take its tracks, `tracksOf`: the fewest, by the left-edge algorithm, nets that overlap on
  different ones, ordered so the runs joining them cross the fewest others, so a bundle out of a column of rows nests,
  the higher row on the outer track. The tracks are `trackPitch`, 5 pixels, apart, spread evenly about the corridor's
  preferred line, a narrow gap's midline or the router's, `pitch` off any pinned run beside them, and moved as little
  as keeps them in its span. A run moves sideways only, `moveRun`, the runs joining it lengthening or shortening, so
  its bends, its directions and its ports stay; ports stay level with their rows, as moving one would bend its row's
  leg. Runs down are placed first, then runs across. Where a gap can't hold its tracks, and its pinned runs, `wideningOf`
  says by how much, and the folder bounding it widens there: a `--widen-left`, `--widen-right`, `--widen-top` or
  `--widen-bottom` padding inside its border, else a `--widen-before` or `--widen-after` margin in its row of folders,
  a `--widen-above` or `--widen-below` margin in its column of folders or boxes, or the header's `--widen-below`; the
  links are routed again on the wider layout, from the layout as drawn, until every gap holds its tracks, at most four
  times; a widening that didn't move apart what bounds its gap, measured once all are made, is taken back. Then, on the final layout, `uncross` lessens the crossings of the whole drawing, `crossingsOf`, a run down
  crossing a run across of another net strictly inside both: corridor by corridor, it orders each one's tracks again
  by where the runs joining them now are, those across having moved after those down were ordered, and trades
  neighbouring tracks, keeping each change only where the links on them cross fewer, until none helps.

## Performance

Apple M4 Max, Chromium, the dev server. Load is from navigation to the links drawn; a fold, of the first open module, draws every link again; a
hover outlines what's related and brings its links forward. Links count the todo sample with todos' sub-features expanded, and the others as they load.
Load and fold are medians of five, measured against the routing of 659906b0 and as it is now.

| Document | Nodes | Links | Load ms, 659906b0 → now | Fold ms, 659906b0 → now | Hover ms, median |
|---|---:|---:|---:|---:|---:|
| ecs-todo-vanillajs | 133 | 81 | 319 → 235 | 152 → 48 | 0.5 |
| ecs-particles-webgpu | 24 | 6 | 152 → 161 | 6 → 5 | 0.4 |
| ecs-voxel-editor | 338 | 469 | 2308 → 792 | 2424 → 591 | 0.4 |

A load's time past drawing the links is the app starting and laying out the map: the todo sample's links take about 25
ms of its 235, the voxel editor's about 560 of its 792.

### Routing performance

`pnpm run bench` times each phase of drawing the links, as the browser's performance timeline shows them (`links: …`
measures, also in DevTools' Performance panel), for each map as its first open module folds, the median of five, with
a checksum of the links' corners and how many times they cross, so a change that should leave the routes alone shows
that it did. Drawing the voxel editor's links, in ms, summed over the passes (×) each phase runs:

| Phase | 659906b0 | Now |
|---|---:|---:|
| measure: the layout, from the page | 23.5 ×4 | 18.0 ×3 |
| lanes: clearances, and the heights a link may leave its box at | 31.7 ×4 | 13.3 ×3 |
| grid: the router's grid, and where each link turns out of its end | 36.2 ×4 | 22.3 ×3 |
| ports | 1.0 ×4 | 0.7 ×3 |
| route: a path for each link | 978 ×4 | 290–310 ×3 |
| tracks: runs sharing a corridor on parallel tracks | 367 ×4 | 50 ×3 |
| widen: gaps widened, and those that didn't widen taken back | 0.1 ×3 | 1.1 ×3 |
| uncross: tracks rearranged to cross less, once | 780 | 147 |
| total | 2219 | 560 |

The todo sample's take 56 ms (99.9 with todos' sub-features expanded), and 23 (36).

What helped, the routes the same throughout but where said:

- **The router's queue.** Profiling (a CPU profile of the fold, through CDP) put most of routing in the search's binary
  heap: about 7.9 million states popped over the four passes, 2,900 a search, nearly all at the fewest bends a path
  can have, the search ruling out the paths only a little longer than a straight one. The heap is a class over typed
  arrays; the state reached going straight on, usually the next one popped, is held out of the heap; states a bend or
  more worse than the least are set aside unordered until the heap empties. Each node's column and row are looked up
  rather than divided out.
- **Routes carry only their corners.** A route listed every grid node it passed, hundreds a link, which every later
  step walked. Its shape is the same; the crossing pass, matching a run by its index among the points, had lost runs
  to the nodes a moved run dragged along and reorders those corridors now, crossing a few fewer: the browser tests'
  crossing counts are lower by that.
- **A widening that doesn't widen its gap is taken back.** The voxel editor's links need a gap below its `view` module
  widened; what widens it, `view`'s margin below, moves nothing, `view` last in its column, so each pass widened it
  again, to no avail, and routed every link again for it, four passes instead of three, 536 px of blank space below
  the module. Each widening is measured once all are made, what bounds the gap on each side as laid out, and one that
  didn't move them apart is taken back: the routes are those of before, without the space, the particles sample's
  too, whose one widening was such a one.
- **Crossings counted once.** The crossing pass counted the crossings of the links a trade moves against every link,
  before and after each of about 2,600 trades. A table keeps each two links' crossings, a link's total, and counts again
  only a moved link's, against the links near the runs it changed, over runs packed in typed arrays; a trade taken
  back restores what it had.
- **Tracks without needless work.** Runs near each other found in order across, not by every pair; a run moving to
  another track weighed by its own crossings, not the corridor's; every order of a corridor's tracks tried in place;
  a run's free span found among the faces of its own axis.
- **Once a pass.** Where a link turns out of each point, found for each link end and height, is found once; a port's
  lanes are checked against only the zones and boxes in their way.
- **A corridor's order of tracks** is the cheapest found over the sets of tracks placed (the first cheapest in
  lexicographic order, as trying every order found), not by trying every order.

What didn't: a spatial index of the links' bounds, or of their runs by cells, to find those near a moved link (their
upkeep cost more than the bounds checks it saved, the links being long); landmarks for the router (distances from the
grid's corners and edges, as a lower bound on a path's length, cut the states popped by 7% for 270 ms of Dijkstra a
fold); a four-way heap, finer levels in the queue, and a closure for the search's moves; counting a moved link's
crossings by only the runs it changed, and counting a trade's crossings before keeping any. The length of a path is
what the search mostly waits on: with each goal's exact distance, ignoring bends, as its estimate, it pops a sixth as
many states, but finding that distance, by a search back from the goal to the start, visits 11.5 million nodes a fold
against the 5 million states it saves; cut short, the bound it gives saves nothing. Of the searches a pass makes, 4%
have the same ends as the pass before, the widening having moved the rest.

## Follow-ups

Open items are in [FOLLOWUPS.md](FOLLOWUPS.md).

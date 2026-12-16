# @adobe/ecs-architecture

The architecture standard for applications on [`@adobe/ecs`](../ecs): features split into layers and nested by what
they build on, one public declaration per file, systems every frame reaches. Its checker enforces it, and its agent rules teach it to Claude Code
and GitHub Copilot. The standard is [standard.md](standard.md).

```sh
pnpm add -D @adobe/ecs-architecture
pnpm exec ecs-architecture agents
```

## Architecture map

An app draws its architecture map with one plugin in its Vite config, in place of `Compiler.plugin()`, which it
includes, and `@adobe/ecs-architecture-viewer` installed as a devDependency beside this package:

```ts
import { Architecture } from "@adobe/ecs-architecture/vite";

export default defineConfig({ plugins: [Architecture.plugin()] });
```

The dev server shows the map at `/architecture/`. It follows the source: a moment after a file of the source folder
changes, open maps reload, keeping their view, which their address holds. Every build writes the map to
`architecture/` in its output folder, `dist/architecture/`, beside the app; publish it with the app.
`Architecture.plugin({ compiler, map })` takes the compiler's options, as `Compiler.plugin` takes them, and
`map: { path }`, where the dev server shows the map, or `map: false` for none.

A node's file links to its line: in VS Code in dev, and on GitHub in a build, at the commit built, by the package.json's
`repository`, `"adobe/data"`, a git url, or `{ "url": ..., "directory": "packages/my-app" }` for a package inside the
repository. Without a GitHub `repository`, the build's map shows files unlinked. Without Vite, `ecs-architecture map`
writes the same map.

### Private repositories

A private repository needs no published site for its maps: the dev server shows the map at `/architecture/`, and a
build's `dist/architecture/index.html` opens from disk. Its links to the source open for whoever can read the
repository on GitHub.

## Commands

Run in the app's package folder:

- `ecs-architecture check [--format text|github|json]` reports each file breaking a rule, with its rule's id and how
  to fix it, and exits 1 if any does. `--format github` writes them as annotations on a pull request's diff.
- `ecs-architecture agents [--check]` writes the agent rules at the repository's root, or in the folder
  `"agents"` names relative to the package: a block in `AGENTS.md`, and
  for each kind of file, by its path, the rules of this package and of `@adobe/ecs` in `.claude/rules/ecs/` for Claude
  Code and `.github/instructions/ecs/` for Copilot. A rule's file is named for the paths it covers:
  `system._.ts.md` for `**/system.*.ts`, `model/_.md` for `**/model/**`. A `CLAUDE.md` at the root gets
  `@AGENTS.md`, since Claude Code reads `AGENTS.md` only without one. Commit what it writes, so every agent, in the
  cloud and in review too, reads it; run it again after upgrading either package.

- `ecs-architecture map [--out <folder>] [--web]` writes the app's architecture map to `dist/architecture/`, or the folder
  `--out` names: open `dist/architecture/index.html`, from disk, in a browser. It draws the app's folders and modules,
  the components, resources and indexes they declare, their systems, custom elements and plugins, and the links between them,
  with `@adobe/ecs-architecture-viewer`, which the app installs as a devDependency beside this package; the folder holds
  the viewer's built files and `map.js`, setting `globalThis.architectureMap` to the app's architecture document.
  An app adds `"architecture": "ecs-architecture map"` to its scripts. Its links open the source in VS Code, or, with
  `--web` or where `CI` is set, on GitHub, as a build's do.
- `ecs-architecture map --json [<file>] [--web]` writes the architecture document alone, below, to
  `dist/architecture.json` when no file follows it, and needs no viewer.

An app's tests can run both, `agents` with `--check`, so CI fails once the source or the rules drift.

## Library

`check(files, config?)` takes every `.ts` and `.md` file of the source folder, by its path there, to its text, and
resolves to the violations the command reports. `architectureOf(files, name, config?)` takes the same files and resolves to
the app's `ArchitectureDocument`: flat, `{ format: 1, name, links?, root, nodes }`, its `links.source` a url template
of links to the source, `{file}` and `{line}` standing for a node's, every node by an id such as
`system:features/todos/model/system.add-todo.ts#addTodo`, each naming its `parent` and the nodes it refers to by id.
Its kinds are `folder`, `component` and `resource` (with its `type`, its `public` trait, and whether its module's public
files export it, `exported`: one they don't is listed when a system, index or query uses it, in the module holding its
file), `index` (with the components it's keyed by, in order, its `with` and `not`, whether it's
`sorted` and `unique`, and whether it's `exported`), `archetype` (a TypeSpace's `components` member,
`[todo, label, done, order] as const`, named for the TypeSpace, `Todo`: its `members`, the components in order, a spread
or named list standing for its own; its `typeSpace`, the TypeSpace's folder, and its `operations`, the systems and
indexes the TypeSpace declares; the systems spawning entities with it, `spawn(Todo.components)` or
`spawn([...Todo.components, extra])`, its `spawnedBy`; and `exported`), `system` (with the
indexes its `lookups` look up, each `changed` where it watches them, and, where the build compiles it, `compiled`:
`{ runsOn, js?, wasm?, wgsl? }`, what runs it by default in the build's words, and its JS kernel, its WASM kernel as WAT
and its WGSL compute shader, each `{ state: "compiled", code }`, `{ state: "eligible", code, reason }` for code it would
compile to if declared so, or `{ state: "registration", reason }` for code the world generates only when it registers
it), `element`, `property`, `event`, `field` (a system's input's
or an event's detail's, written in place or named), `plugin`, `connect`, `definitions` (an elements constant) and
`listener` (an event a connect handles, with each system it runs and which event field each input field is given).
Types are as written, without `readonly`, a system's input's as its `inputType`; where one names an object type of the
app's own files, an alias or interface, imported or not, its node's `expanded` gives that type's fields:
`{ start: number; end: number }`. Its optional `accessOf` and `compiledOf` give what each system uses and what it
compiles to; `ecs-architecture map` and the Vite plugin pass the build's own, describing each file with systems as
`@adobe/ecs`'s compiler does, with the components and resources it imports from the app laid out beside it, as the world
lays them out when it registers its systems. A file the build can't compile shows no compiled forms. It reads no file and writes none. In node they parse
with the app's Vite; in a browser, built by Vite, with oxc's WebAssembly parser, `@oxc-parser/binding-wasm32-wasip1`,
which the app installs to run them there. It loads its parser on the first call.

## Configuration

Each part of the organization is configurable in the app's `package.json`, under `"ecsArchitecture"`; `defaults`
holds the standard's:

```json
{
    "ecsArchitecture": {
        "source": "src",
        "layers": { "elements": ["elements"], "model": ["model"], "ports": ["model", "ports"], "view": ["model", "elements", "view"] },
        "kinds": ["type", "constant", "component", "resource", "index", "query", "function", "system", "plugin", "element"]
    }
}
```

`kinds` sets what a public declaration's file may be named by, after any modifiers of the app's own; `headless` the
layers that run headless, and `banned` the modules a layer may not import. `agents` is the folder the agent rules go in, for an app in
a repository copied into another.

## Upgrading to 0.8.0

An archetype is a TypeSpace, and its operations are its members ([standard.md](standard.md#typespaces)). For each
`archetype.<name>.ts`, say `archetype.todo.ts` exporting `Todo` in a `model`:

1. Make `model/todo/`: `todo.ts` holding `export type Todo = Archetype.Row<typeof components>;` and
   `export * as Todo from "./index.js";`, `components.ts` holding the list, `export const components = [...] as const
   satisfies Archetype;`, and an `index.ts` re-exporting each member. In the layer's `index.ts`, replace the archetype's
   re-export with `export * from "./todo/todo.js";`.
2. Write `commands.spawn(Todo.components)` and `[...Todo.components]` where `Todo` was.
3. Run `check`: it reports each system and index using only the archetype's components and its indexes,
   `archetype-owns`; move each into the TypeSpace, named without the type's name, `addTodo` as `add`, and call it as
   `Todo.add`. Its members use the layer's components by their paths, `../component.done.js`.
4. Drop `archetype` from any `kinds` your `ecsArchitecture` configuration lists, and run `ecs-architecture agents`.

## Upgrading to 0.7.2

A layer's plugin is `plugin` in `plugin.ts`, its parts in `plugin/`: rename each `plugin.<feature>-<layer>.ts` to
`plugin.ts`, its folder `plugin.<feature>-<layer>/` to `plugin/`, and its export to `plugin`. Other modules import it
through a namespace of the layer's index named for its feature and layer, `import * as TodosView from
"../../todos/view/index.js"`, as `TodosView.plugin`; `check` reports each named import of `plugin` with that fix.

## Upgrading to 0.5

0.5 nests features and replaces systems lists with plugins. For an app that followed 0.4:

1. **Features move into `src/features/`.** Relative imports between them don't change. A folder that only grouped
   features gets a layer of its own that passes on its sub-features' (its plugin, its index), or its sub-features move
   up; a feature that builds on another nests in its `features/`.
2. **What `"ecsArchitecture.apps"` named starts the app in `features/main`:** a page in an entry,
   `features/main/view/entry.page.ts`, which the page's `<script type="module" src>` loads; a node script or worker in
   an entry of its own; each of several apps a page switches between as a sub-feature of `main`. Remove `apps` from
   `package.json`.
3. **Each `constant.systems.ts` becomes the layer's plugin,** `plugin.<feature>-<layer>.ts` exporting
   `<feature><Layer>: Plugin = { systems: [...] }`, merged with any plugin the layer had. A plugin lists only its own
   layer's systems: a ports plugin that listed its model's starts beside the model's. A layer with no systems and no
   `connect` has no plugin. Remove `systems` from `package.json`.
4. **Private folders are `internal/`, or the parts of one declaration** in the folder named for it: move each file of
   `shared/` and `systems/` into `internal/`, then each file `check` reports as `internal-single-use` into the folder
   of the declaration it names.
5. **What tests share is a test feature,** in the `test/` of the lowest feature whose tests share it.
6. **Diagrams are gone:** delete each `ARCHITECTURE.md`, the `<!-- architecture:start -->` blocks of READMEs and any
   `ecs-architecture diagrams` script, then run `ecs-architecture agents` again.

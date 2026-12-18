# CLAUDE.md

## Writing

Write for a reader who sees only the finished thing: the code, the doc, the README. They never saw the request, the
conversation, the diff or the alternatives. Tell them what it is and what it does.

- **Names first.** Code documents itself through names. Comment only what the code and its names can't show: an
  invariant, a unit, a constraint that isn't visible, why a surprising choice is correct.
- **Test each sentence:** would it still be true, and still matter, if the code had always been this way? If not,
  cut it or move it where it belongs.
- **Where things go instead:**

  | What | Where |
  |---|---|
  | Why it changed, and what it replaced | the commit message or PR |
  | A regression it guards against | a test that states it |
  | Work left, open questions | follow-ups |

- **Cut, for example:**
  - "uses X because Y", when the reader doesn't need Y to use X;
  - "X, not B, C or D": say what is done;
  - "previously", "now", "instead of", "moved from", "whose source of truth is…".

## Never use top-level await

Do not use `await` at module top level anywhere in this repo's package sources. Defer async work to a lazy-init pattern: store the in-flight promise in a closure and `await` it inside the methods that need it.

**Why:** Bundlers (Rolldown / Vite 8) wrap any module containing TLA — and every module that transitively imports it — in an async lazy-init function whose exports are only available via `await`. When those wrappers participate in an import cycle (very common through barrel re-exports), the cycle becomes a circular-await chain with no live-binding escape hatch, and the whole graph deadlocks silently. Native ESM in dev resolves cycles via live bindings, so dev appears fine; only the bundled output hangs, with no console error.

See `packages/data/src/cache/data-cache.ts` (`createGlobalDataCache`) for the lazy-init pattern, and `packages/data/src/cache/blob-store.ts` (`cachePromise` inside `createBlobStore`) for the same idea applied at factory scope.

## Workspace script conventions

The root and CI never name individual packages. They invoke uniform recursive
scripts (`pnpm -r run <script>`), which pnpm runs in dependency order and skips
for packages that don't define the script. Each package owns *how* it does each
step; the pipeline just calls the standard name. This is what keeps the monorepo
scalable — a new package "just works" with zero edits to any central list.

Standard script names a package may define:

- **`build`** — produce dist / bundle; must fail on type or bundler errors.
- **`typecheck`** — type-check (usually `tsc -b` or `tsc --noEmit`).
- **`test`** — run the package's *complete* suite, self-contained and runnable
  in CI. If a package needs a browser it installs and drives it itself (see
  `data-persistence`, whose `test` installs chromium and runs both projects).
  Keep long/optional lanes under suffixed names (`test:browser`, `test:perf`)
  that the uniform pipeline does not call.
- **`lint`** — lint the package.
- **`dev`** — local dev/watch.
- **`docs`** — generate the package's documentation (e.g. typedoc). What a
  package publishes to the GitHub Pages site is its `pages` field: a list of
  `{ "from", "to" }`, a folder of the package and its path on the site (`"."`
  for the root). The docs workflow runs `pnpm -r run build` and
  `pnpm -r run docs`, then `scripts/collect-pages.mjs` copies every package's
  `pages`, so publishing never names a package.

Do **not** add a `publish-public` (or similar) script. Publishing is governed
*only* by the `private` field: `pnpm -r publish` publishes every package with
`private: false` and skips the rest. Every package must set `private`
explicitly — an absent `private` means "publishable" to npm, which we forbid so
nothing ships by accident. `scripts/check-workspace-conventions.mjs` (run in CI
via `pnpm run check:workspace`) enforces both rules.

A publishable package lists what it ships in `files` (e.g. `["dist",
"README.md", "LICENSE"]`): without it, packing falls back to the root
`.gitignore`, which ignores `dist`. After the build, `pnpm run check:publish`
(`scripts/check-publish.mjs`, publint) checks every `private: false` package:
each entry its `package.json` names is in the packed tarball, and `exports` list
`types` first. CI runs it, and `pnpm publish` runs it before publishing.

A release is a version bump merged to `main` (`pnpm bump` raises every
lockstep package's): once CI passes there, `.github/workflows/publish.yml`
publishes every package whose version isn't on npm yet, through npm's trusted
publishing, with no token. npm trusts it per package, so a new publishable
package is published by hand once, then its settings on npmjs.com name
`adobe/data`, `publish.yml` and the `npm` environment. Each publishable package
names this repository and its folder in `repository`, which trusted publishing
checks; the convention check enforces it.

To make a package publishable, set `private: false`; to hold it back, set
`private: true`. That one field is the single source of truth — there is no list
to update anywhere else.

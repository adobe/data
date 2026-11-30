// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Architecture } from "@adobe/ecs-architecture/vite";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Connect, type Plugin } from "vite";

const packageRoot = fileURLToPath(new URL(".", import.meta.url));
/** The folder of packages beside this one, whose `dist/architecture.json` the dev server offers. */
const packages = fileURLToPath(new URL("..", import.meta.url));
/** The document the dev page shows when its url names none: the todo sample's. */
const defaultMap = "ecs-todo-vanillajs";

/** A package's document, as `ecs-architecture map --json` writes it, or null when it has none yet. */
const documentOf = (name: string): string | null => {
    const file = `${packages}${name}/dist/architecture.json`;
    return /^[\w.-]+$/.test(name) && existsSync(file) ? readFileSync(file, "utf8") : null;
};

/**
 * Serves, in dev, `/maps/<package>.json`, a sibling package's document, which `?map=/maps/<package>.json` loads, and
 * `/map.js`, setting `globalThis.architectureMap` to the todo sample's, as a built viewer's `map.js` does.
 */
const maps = (server: { readonly middlewares: Connect.Server }): void => {
    server.middlewares.use((request, response, next) => {
        const path = (request.url ?? "").split("?")[0] ?? "";
        const named = /^\/maps\/([\w.-]+)\.json$/.exec(path)?.[1];
        if (named !== undefined) {
            const document = documentOf(named);
            if (document === null) return next();
            response.setHeader("Content-Type", "application/json");
            response.end(document);
            return;
        }
        if (path !== "/map.js") return next();
        response.setHeader("Content-Type", "text/javascript");
        response.end(`globalThis.architectureMap = ${documentOf(defaultMap) ?? "undefined"};\n`);
    });
};

/** The built viewer's page: its style sheet, the document's `map.js` beside it, and the viewer, as classic scripts, which load from disk. */
const shell: Plugin = {
    name: "architecture-viewer-shell",
    apply: "build",
    generateBundle() {
        this.emitFile({ type: "asset", fileName: "index.html", source: readFileSync(`${packageRoot}shell.html`, "utf8") });
    },
};

/**
 * Serves the dev page, `index.html`, with the sibling packages' documents; builds the viewer into `dist` as
 * `viewer.js` and `viewer.css`, with fixed names, and its page, `index.html`, which loads them and `map.js`. The ECS's
 * worker script, which the viewer never starts, as it runs its world on the page's thread, is `viewer-worker.js`; a
 * classic script has no `import.meta`, which only starting a worker reads. The viewer's own map goes in
 * `dist/architecture/`, which no map copies, as a map copies only the files at the top of `dist`.
 */
export default defineConfig({
    plugins: [Architecture.plugin(), { name: "architecture-maps", configureServer: maps }, shell],
    worker: { rolldownOptions: { output: { entryFileNames: "viewer-worker.js" } } },
    build: {
        rolldownOptions: { transform: { define: { "import.meta": "{}" } } },
        outDir: fileURLToPath(new URL("dist", import.meta.url)),
        emptyOutDir: true,
        cssCodeSplit: false,
        lib: {
            entry: fileURLToPath(new URL("src/features/main/view/entry.page.ts", import.meta.url)),
            formats: ["iife"],
            name: "architectureViewer",
            fileName: () => "viewer.js",
            cssFileName: "viewer",
        },
    },
});

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Compiler } from "@adobe/ecs/compiler";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Bundles the runner for plain node into `dist/run`, with @adobe/ecs kernels compiled as in a production build and its pool
 * worker beside it as `worker.js`, where a node world starts its workers from, loading
 * the AssemblyScript kernels from `dist/assembly`, where `build:wasm` writes them.
 */
export default defineConfig({
    plugins: [Compiler.plugin()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
        ssr: true,
        outDir: path("dist/run"),
        emptyOutDir: true,
        target: "esnext",
        minify: false,
        rolldownOptions: {
            input: { run: path("src/run.ts"), worker: path("node_modules/@adobe/ecs/dist/implementation/world/worker.js") },
            external: ["#assembly"],
            output: { entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js" },
        },
    },
    ssr: { noExternal: true },
});

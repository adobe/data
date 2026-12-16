// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Architecture } from "@adobe/ecs-architecture/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { isolation } from "./isolation.ts";

/**
 * Serves and builds the page in `src`, into `dist`, cross-origin isolated for shared memory; with its architecture map,
 * at `/architecture/` in dev and in `dist/architecture/`.
 */
export default defineConfig({
    root: fileURLToPath(new URL("src", import.meta.url)),
    publicDir: fileURLToPath(new URL("public", import.meta.url)),
    plugins: [Architecture.plugin(), isolation],
    build: { outDir: fileURLToPath(new URL("dist", import.meta.url)), emptyOutDir: true, sourcemap: true },
});

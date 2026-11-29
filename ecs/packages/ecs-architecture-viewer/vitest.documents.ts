// © 2026 Adobe. MIT License. See /LICENSE for details.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";

/** The apps whose documents the browser tests draw: the samples', and this package's own. */
const apps = ["ecs-todo-vanillajs", "ecs-particles-webgpu", "ecs-voxel-editor", "ecs-architecture-viewer"] as const;

declare module "vitest" {
    interface ProvidedContext {
        /** Each app's document, as `ecs-architecture map --json` writes it, by its package's folder name. */
        documents: Record<string, string>;
    }
}

/** Writes each app's document, as `pnpm dev` serves it, and gives them to the browser tests. */
export default (project: TestProject): void => {
    const cli = fileURLToPath(new URL("../ecs-architecture/bin/ecs-architecture.js", import.meta.url));
    const documents: Record<string, string> = {};
    for (const app of apps) {
        const folder = fileURLToPath(new URL(`../${app}/`, import.meta.url));
        execFileSync(process.execPath, [cli, "map", "--json"], { cwd: folder });
        documents[app] = readFileSync(`${folder}dist/architecture.json`, "utf8");
    }
    project.provide("documents", documents);
};

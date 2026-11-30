// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { build } from "vite";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const outDir = realpathSync(mkdtempSync(join(tmpdir(), "ecs-architecture-viewer-")));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

it("builds a page, a style sheet and a classic script, by fixed names, that load from disk beside a map.js", async () => {
    await build({ configFile: join(packageRoot, "vite.config.ts"), logLevel: "silent", build: { outDir, emptyOutDir: true } });
    expect(readdirSync(outDir).sort()).toEqual(["architecture", "index.html", "viewer-worker.js", "viewer.css", "viewer.js"]);
    // Its own map, which no map copies, as a map copies only the files at the top of the build.
    const map = readdirSync(join(outDir, "architecture"), { withFileTypes: true });
    expect(map.every(entry => entry.isFile())).toBe(true);
    expect(map.map(entry => entry.name)).toEqual(expect.arrayContaining(["index.html", "map.js", "viewer.css", "viewer.js"]));
    const page = readFileSync(join(outDir, "index.html"), "utf8");
    // Classic scripts, by relative paths: a module script doesn't load from a file: url.
    expect([...page.matchAll(/<script([^>]*)>/g)].map(match => match[1])).toEqual([` src="./map.js"`, ` src="./viewer.js"`]);
    expect(page).toContain(`<link rel="stylesheet" href="./viewer.css">`);
    expect(page).toContain("<architecture-map>");
    const code = readFileSync(join(outDir, "viewer.js"), "utf8");
    expect(code).not.toMatch(/^\s*(import|export)\s/m);
    for (const name of ["architecture-map", "map-folder", "map-box", "map-row", "map-links", "map-tip", "map-note"]) expect(code).toMatch(new RegExp(`["'\`]${name}["'\`]`));
    expect(readFileSync(join(outDir, "viewer.css"), "utf8")).toContain("map-row");
}, 60000);

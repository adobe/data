// © 2026 Adobe. MIT License. See /LICENSE for details.
// Runs the GPU move in headless Chromium on this machine's GPU, served by Vite with the ECS's compiler plugin and
// cross-origin isolated, so the page's WASM kernels have shared memory, and prints its results as bench.mjs does.
//
//   node scripts/gpu.mjs [--particles <n>]

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import { Compiler } from "@adobe/ecs/compiler";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const at = args.indexOf("--particles");
const particles = at >= 0 ? args[at + 1] : "1000000";

const server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [Compiler.plugin()],
    server: { port: 0, headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
});
await server.listen();
const origin = server.resolvedUrls?.local[0] ?? "http://localhost:5173/";
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-unsafe-webgpu"] });
try {
    const page = await browser.newPage();
    const results = [];
    const finished = new Promise((resolve, reject) => {
        page.on("console", message => {
            const text = message.text();
            if (text.startsWith("result ")) results.push(JSON.parse(text.slice("result ".length)));
            else if (text === "done") resolve();
            else if (text.startsWith("error ")) reject(new Error(text.slice("error ".length)));
        });
        page.on("pageerror", reject);
    });
    await page.goto(`${origin}gpu.html?count=${particles}`);
    await finished;
    const format = value => value >= 100 ? Math.round(value).toLocaleString("en-US") : Number(value.toPrecision(3)).toString();
    console.log(`GPU: ${results[0]?.gpu}`);
    console.log(`| Implementation | Fastest ms | Median ms | ns per moved particle | Passes |`);
    console.log(`|---|---:|---:|---:|---:|`);
    for (const r of results) console.log(`| ${r.name} | ${format(r.fastest)} | ${format(r.median)} | ${format((r.fastest * 1e6) / r.moved)} | ${r.passes} |`);
} finally {
    await browser.close();
    await server.close();
}

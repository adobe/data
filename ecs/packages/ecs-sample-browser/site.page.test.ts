// © 2026 Adobe. MIT License. See /LICENSE for details.
import { cpSync, createReadStream, existsSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "vite";
import { chromiumArgs } from "./chromium.test-helper.js";
import { packages, samples } from "./samples.ts";

// The built samples, served as a static host such as GitHub Pages serves them: without the headers that isolate a
// page across origins, which the samples' service worker gives them. Each sample's architecture map, which its own
// build writes to its `dist/architecture/`, goes beside its page, as the site publishes it.

const types: { readonly [extension: string]: string } = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png" };

let outDir = "";
let server: Server;
let url = "";
let browser: Browser;
beforeAll(async () => {
    outDir = realpathSync(mkdtempSync(join(tmpdir(), "ecs-samples-")));
    await build({ configFile: fileURLToPath(new URL("vite.config.ts", import.meta.url)), logLevel: "warn", build: { outDir, emptyOutDir: true } });
    for (const { name } of samples()) {
        const map = `${packages}${name}/dist/architecture`;
        if (existsSync(map)) cpSync(map, join(outDir, name, "architecture"), { recursive: true });
    }
    if (!existsSync(join(outDir, "ecs-todo-vanillajs", "architecture"))) throw new Error("no todo sample's map: build ecs-todo-vanillajs first");
    server = createServer((request, response) => {
        let file = join(outDir, normalize(decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)));
        try {
            if (!file.startsWith(outDir)) throw new Error("outside the site");
            if (statSync(file).isDirectory()) file = join(file, "index.html");
            statSync(file);
        } catch {
            response.writeHead(404).end();
            return;
        }
        response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" });
        createReadStream(file).pipe(response);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("the server isn't listening on a port");
    url = `http://127.0.0.1:${address.port}/`;
    browser = await chromium.launch({ channel: "chromium", args: chromiumArgs });
}, 180000);
afterAll(async () => {
    await browser.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(outDir, { recursive: true, force: true });
});

/** The sample browser at the site's root page with `hash`, once it's isolated, and the frame of the sample it shows. */
const sample = async (hash: string): Promise<{ readonly page: Page; readonly frame: Frame; readonly errors: string[] }> => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${url}${hash}`);
    await page.waitForURL(/ecs-sample-browser\//);
    await page.waitForFunction(() => crossOriginIsolated, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector("iframe")?.contentWindow?.crossOriginIsolated === true, null, { timeout: 30000 });
    // What the page and its sample threw before the page was isolated, which loads it again, is gone with it.
    errors.length = 0;
    const frame = page.frames().find(item => item.parentFrame() === page.mainFrame());
    if (frame === undefined) throw new Error("no sample's frame");
    return { page, frame, errors };
};

it("opens the sample browser from the site's root, isolated by its service worker, its pages' urls relative", async () => {
    const { page, errors } = await sample("");
    try {
        expect(new URL(page.url()).pathname).toBe("/ecs-sample-browser/");
        expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/isolation-worker\.js$/);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
});

it("runs the todo sample, adding a todo", async () => {
    const { page, frame, errors } = await sample("#ecs-todo-vanillajs");
    try {
        await frame.locator("todo-entry input").fill("milk");
        await frame.locator("todo-entry input").press("Enter");
        await frame.locator("todo-row").first().waitFor();
        expect(await frame.locator("todo-row").count()).toBe(1);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
});

it("runs the particles sample, frame after frame", async () => {
    const { page, frame } = await sample("#ecs-particles-webgpu");
    try {
        // A sample's page served from the site is what this checks, not its speed: a software adapter, as CI's runners
        // have, can't draw the default million particles ten times in a minute.
        await frame.goto(new URL("?count=4096", frame.url()).href);
        const webgpu = await frame.evaluate(async () => (await navigator.gpu?.requestAdapter()) !== null && navigator.gpu !== undefined);
        if (!webgpu) {
            await frame.waitForFunction(() => document.querySelector("#stats")?.textContent === "This browser has no WebGPU.");
            return;
        }
        const drawing = frame.waitForFunction(() => {
            const stats: unknown = Reflect.get(globalThis, "sampleStats");
            return typeof stats === "function" && Number(Reflect.get(Object(stats()), "frames")) > 10;
        }, null, { timeout: 60000 });
        // What the page shows, for a failure: its overlay, its stats, and its adapter.
        await drawing.catch(async (error: unknown) => {
            const shown = await frame.evaluate(async () => {
                const stats: unknown = Reflect.get(globalThis, "sampleStats");
                const adapter = await navigator.gpu?.requestAdapter();
                return {
                    overlay: document.querySelector("#stats")?.textContent ?? null,
                    stats: typeof stats === "function" ? JSON.stringify(stats()) : null,
                    adapter: adapter === null || adapter === undefined ? null : JSON.stringify({ vendor: adapter.info.vendor, architecture: adapter.info.architecture, fallback: adapter.info.isFallbackAdapter }),
                };
            });
            throw new Error(`the particles sample drew no frames: ${JSON.stringify(shown)}`, { cause: error });
        });
    } finally {
        await page.close();
    }
}, 90000);

it("runs the transfers sample, its sprites drawn on a worker", async () => {
    const { page, frame, errors } = await sample("#ecs-transfers-canvas");
    try {
        await frame.waitForFunction(() => /^([2-9]|\d\d) sprites, .* frame \d+/.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 60000 });
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("runs the views sample, its world on a worker drawing into both canvases", async () => {
    const { page, frame, errors } = await sample("#ecs-gpu-views");
    try {
        const webgpu = await frame.evaluate(async () => navigator.gpu !== undefined && (await navigator.gpu.requestAdapter()) !== null);
        if (!webgpu) {
            await frame.waitForFunction(() => document.querySelector("#stats")?.textContent === "This browser has no WebGPU.");
            return;
        }
        await frame.waitForFunction(() => /^frame (1\d|[2-9]\d|\d{3,}) /.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 60000 });
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("shuts the views sample's world down when its page is hidden for leaving", async () => {
    const { page, frame, errors } = await sample("#ecs-gpu-views");
    try {
        const webgpu = await frame.evaluate(async () => navigator.gpu !== undefined && (await navigator.gpu.requestAdapter()) !== null);
        if (!webgpu) return;
        const drawn = (): Promise<string> => frame.evaluate(() => document.querySelector("#stats")?.textContent ?? "");
        await frame.waitForFunction(() => /^frame (1\d|[2-9]\d|\d{3,}) /.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 60000 });
        await frame.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
        // The world on the worker says it disposed itself and destroyed its device.
        await frame.waitForFunction(() => {
            const stats: unknown = Reflect.get(globalThis, "sampleStats");
            return typeof stats === "function" && Reflect.get(Object(stats()), "left") === true;
        }, null, { timeout: 10000 });
        const stopped = await drawn();
        await page.waitForTimeout(1000);
        expect(await drawn()).toBe(stopped);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("leaves the views sample for another tab once the sample says it shut down, the page staying responsive", async () => {
    const { page, frame, errors } = await sample("#ecs-gpu-views");
    try {
        const webgpu = await frame.evaluate(async () => navigator.gpu !== undefined && (await navigator.gpu.requestAdapter()) !== null);
        if (webgpu) await frame.waitForFunction(() => /^frame (1\d|[2-9]\d|\d{3,}) /.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 60000 });
        // What the sample browser hears, in order: the sample's answer, then the next sample's page loading.
        await page.evaluate(() => {
            const heard: string[] = [];
            Reflect.set(globalThis, "heard", heard);
            addEventListener("message", event => { if (typeof event.data === "object" && event.data !== null && Reflect.get(event.data, "kind") === "ecs-sample-left") heard.push("left"); });
            document.querySelector("iframe")?.addEventListener("load", () => heard.push("loaded"));
        });
        await page.click('nav a[href="#ecs-todo-vanillajs"]');
        // The todo page's markup holds its input before the page finishes loading, so wait for the load itself.
        await page.waitForFunction(() => { const heard: unknown = Reflect.get(globalThis, "heard"); return Array.isArray(heard) && heard.includes("loaded"); }, null, { timeout: 20000 });
        await page.frameLocator("iframe").locator("todo-entry input").waitFor({ timeout: 20000 });
        expect(await page.evaluate(() => Reflect.get(globalThis, "heard"))).toEqual(webgpu ? ["left", "loaded"] : ["loaded"]);
        expect(await page.evaluate(() => document.title)).toMatch(/^Todos/);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("runs the guide at a chapter named in the hash, its threads chapter's program finishing", async () => {
    const { page, frame, errors } = await sample("#ecs-guide/threads");
    try {
        expect(new URL(frame.url()).hash).toBe("#threads");
        await frame.waitForFunction(() => /Finished/.test(document.querySelector("guide-status")?.shadowRoot?.querySelector("sp-status-light")?.textContent ?? ""), null, { timeout: 60000 });
        const run = frame.childFrames()[0];
        expect(await run?.evaluate(() => crossOriginIsolated)).toBe(true);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("names the guide's chapter in its address as the guide changes it, so the address shared opens it", async () => {
    const { page, frame, errors } = await sample("#ecs-guide");
    try {
        await frame.evaluate(() => { location.hash = "#systems"; });
        await page.waitForFunction(() => location.hash === "#ecs-guide/systems", null, { timeout: 10000 });
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("isolates the sample browser again after a hard reload, which loads past its service worker", async () => {
    const { page, errors } = await sample("#ecs-guide/threads");
    try {
        const session = await page.context().newCDPSession(page);
        for (let reload = 0; reload < 2; reload++) {
            await session.send("Page.reload", { ignoreCache: true });
            await page.waitForFunction(() => crossOriginIsolated, null, { timeout: 30000 });
            await page.waitForFunction(() => /Finished/.test(document.querySelector("iframe")?.contentDocument?.querySelector("guide-status")?.shadowRoot?.querySelector("sp-status-light")?.textContent ?? ""), null, { timeout: 60000 });
        }
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 150000);

it("switches the todo sample to its architecture map, its address following the map's view, its links on GitHub", async () => {
    const { page, errors } = await sample("#ecs-todo-vanillajs");
    try {
        await page.click("#map");
        await page.waitForFunction(() => location.hash === "#ecs-todo-vanillajs/architecture");
        const map = page.frameLocator("iframe");
        await map.locator("map-row").first().waitFor({ timeout: 20000 });
        expect(new URL(page.frames()[1]?.url() ?? "").pathname).toBe("/ecs-todo-vanillajs/architecture/");
        expect(await page.locator("#alone").getAttribute("href")).toBe("../ecs-todo-vanillajs/architecture/");
        // A node's note links its file by the document's template.
        const source = await map.locator("map-row").first().evaluate(() => Reflect.get(Object(Reflect.get(Object(Reflect.get(globalThis, "architectureMap")), "links")), "source"));
        expect(source).toMatch(/^https:\/\/github\.com\/adobe\/data\/blob\/[0-9a-f]{40}\/ecs\/packages\/ecs-todo-vanillajs\/src\/\{file\}#L\{line\}$/);
        await map.locator("map-row").first().evaluate(() => history.pushState(null, "", "?focus=features/todos"));
        await page.waitForFunction(() => location.hash === "#ecs-todo-vanillajs/architecture?focus=features/todos");
        expect(await page.locator("#alone").getAttribute("href")).toMatch(/\/ecs-todo-vanillajs\/architecture\/\?focus=features\/todos$/);
        await page.click("#app");
        await page.frameLocator("iframe").locator("todo-entry input").waitFor({ timeout: 20000 });
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("opens a sample's map at the view its address names", async () => {
    const { page, frame, errors } = await sample("#ecs-todo-vanillajs/architecture?focus=features/todos");
    try {
        await page.waitForFunction(() => document.querySelector("iframe")?.contentWindow?.location.pathname.endsWith("/architecture/") === true);
        expect(new URL(frame.url()).search).toBe("?focus=features/todos");
        await frame.locator("map-row").first().waitFor({ timeout: 20000 });
        expect(await frame.evaluate(() => location.search)).toMatch(/^\?focus=features\/todos/);
        expect(await page.locator("#map").getAttribute("aria-current")).toBe("page");
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("follows a link in a sample to another's map, its tab, switch and address following the frame", async () => {
    const { page, frame, errors } = await sample("#ecs-guide/architecture-maps");
    try {
        await frame.locator('a[href="../../ecs-todo-vanillajs/architecture/"]').first().click();
        await page.waitForFunction(() => location.hash === "#ecs-todo-vanillajs/architecture");
        expect(await page.locator('a[href="#ecs-todo-vanillajs"]').first().getAttribute("aria-current")).toBe("page");
        expect(await page.evaluate(() => document.querySelector<HTMLElement>("#view")?.hidden)).toBe(false);
        expect(await page.locator("#map").getAttribute("aria-current")).toBe("page");
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("stays usable when a sample's frame leaves for another site, which it can't read", async () => {
    const { page, frame, errors } = await sample("#ecs-todo-vanillajs");
    try {
        await frame.evaluate(() => { location.href = "https://example.com/"; });
        await page.waitForTimeout(3000);
        expect(errors).toEqual([]);
        await page.locator('a[href="#ecs-guide"]').first().click();
        await page.waitForFunction(() => document.querySelector("iframe")?.getAttribute("src")?.includes("/ecs-guide/src/") === true);
        expect(errors).toEqual([]);
    } finally {
        await page.close();
    }
}, 90000);

it("has no App / Architecture switch for the guide, which has no map", async () => {
    const { page } = await sample("#ecs-guide");
    try {
        expect(await page.evaluate(() => document.querySelector<HTMLElement>("#view")?.hidden)).toBe(true);
    } finally {
        await page.close();
    }
}, 90000);

it("draws its bar with Spectrum's tokens, in the scheme the system prefers", async () => {
    for (const colorScheme of ["light", "dark"] as const) {
        const { page } = await sample("#ecs-todo-vanillajs");
        try {
            await page.emulateMedia({ colorScheme });
            await page.waitForFunction(scheme => document.querySelector("sp-theme")?.getAttribute("color") === scheme, colorScheme);
            const colors = await page.evaluate(() => {
                const probe = document.createElement("div");
                probe.style.background = "var(--spectrum-background-layer-1-color)";
                document.querySelector("sp-theme")?.append(probe);
                const expected = getComputedStyle(probe).backgroundColor;
                probe.remove();
                return { nav: getComputedStyle(document.querySelector("nav") ?? document.body).backgroundColor, expected };
            });
            expect(colors.nav).toBe(colors.expected);
            expect(colors.expected).toBe(colorScheme === "dark" ? "rgb(38, 38, 38)" : "rgb(248, 248, 248)");
        } finally {
            await page.close();
        }
    }
}, 90000);

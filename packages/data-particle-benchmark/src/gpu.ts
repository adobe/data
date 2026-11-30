// © 2026 Adobe. MIT License. See /LICENSE for details.
import { ecs } from "./implementations/ecs.js";
import { check, measure, memoryFloor } from "./measure.js";

/**
 * The page `scripts/gpu.mjs` opens: `gpu.html?count=<particles>`. Checks the GPU move on a few particles, then prints
 * a `result` line each for the GPU move, the same kernel in WASM on the page's thread, and the page's memory floor.
 */
const run = async (): Promise<void> => {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (adapter === undefined || adapter === null) throw new Error("This browser has no WebGPU adapter.");
    // The default limits keep storage bindings to 128 MiB; the world's GPU heap holds every particle.
    const device = await adapter.requestDevice({ requiredLimits: { maxBufferSize: adapter.limits.maxBufferSize, maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize } });
    const count = Number(new URLSearchParams(location.search).get("count") ?? 1_000_000);
    const gpu = `${adapter.info.vendor} ${adapter.info.architecture}`.trim();
    const report = (name: string, timing: object) => console.log(`result ${JSON.stringify({ name, count, moved: Math.ceil(count / 4), gpu, ...timing })}`);
    const onGpu = () => ecs({ mode: "gpu", device });
    await check("ecs kernel gpu", onGpu);
    report("ecs kernel gpu", await measure(onGpu, count));
    report("ecs kernel wasm (browser)", await measure(() => ecs({ mode: "wasm" }), count));
    report("memory floor (browser)", await memoryFloor(count));
};

run().then(() => console.log("done"), (error: unknown) => console.log(`error ${error instanceof Error ? error.stack ?? error.message : String(error)}`));

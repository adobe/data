# @adobe/ecs particle move on the GPU

Apple M4 Max GPU (WebGPU adapter "apple metal-3"), Playwright 1.65.1's headless Chromium, 2026-11-30. The move is a `kernel: "gpu"` system, the same body as the WASM kernel, over the world's GPU copy of position and velocity: `World.create({ [gpuDevice]: device })`. Each move is timed from `world.run` until `device.queue.onSubmittedWorkDone()` resolves. It passes the same check as every other implementation: after one move, every visible and enabled position is 1.

For comparison, the page also runs the WASM kernel on its own thread and the memory floor, cross-origin isolated.

| Particles (moved) | GPU fastest ms | GPU median ms | WASM, 1 thread, ms | Memory floor, 1 thread, ms | GPU ns per moved particle |
|---:|---:|---:|---:|---:|---:|
| 1M (250K) | 0.125 | 0.165 | 0.05 | 0.0375 | 0.5 |
| 4M (1M) | 0.205 | 0.25 | 0.225 | 0.18 | 0.205 |
| 16M (4M) | 0.455 | 0.81 | 0.95 | 0.893 | 0.114 |

## Is it possible?

Yes, with what the ECS already exposes and no changes to it:

- `kernel: "gpu"` compiles the row body to a WGSL compute shader. Rows hold 32-bit numbers and vectors of them, so the f32 vec3 position and velocity qualify, and its query may require tags (`visible`, `enabled`).
- The world keeps a GPU copy of the components its GPU systems use, in one heap buffer. A storage is uploaded once, then only the rows the CPU changes; rows the GPU writes are read back only when the CPU reads them. Between moves, nothing crosses the bus.
- Node has no WebGPU, so this runs in a browser (`pnpm bench:gpu`). GPU kernels have no change filters, lookups, reductions, order or commands yet; this move needs none.

## Why it performs as it does

- **A move costs about 0.12 ms before it touches a particle.** From 1M to 4M moved particles the time grows by 0.25 ms, 0.083 ns per particle, so the fixed part is about 0.12 ms: encoding, submitting, the GPU starting the dispatch and Chromium reporting the work done. At 250K moved particles that latency is nearly all of the 0.125 ms, which is why one CPU thread, at 0.05 ms, wins.
- **The GPU breaks even with one CPU thread at about 1M moved particles** (0.205 ms against 0.225 ms), and with the CPU pool well beyond that.
- **Per particle, the GPU runs at about DRAM speed.** 36 bytes in 0.083 ns is about 430 GB/s, close to the M4 Max's 546 GB/s unified memory bandwidth. At 4M moved particles the move is 2.1× faster than one thread and 2× under the single-thread floor; the CPU's working set, 96 MB at that size, no longer fits in cache, so the CPU drops to DRAM speed too, at one core's share of it.
- **The median trails the fastest by more on the GPU** (0.81 ms against 0.455 ms at 16M) because each move waits for `onSubmittedWorkDone`, whose resolution depends on the browser's scheduling. A frame that only renders what the GPU moved never waits for it, so in an app the latency overlaps the frame rather than adding to it.
- **The GPU is for large counts or data already on the GPU.** For a move whose results feed a GPU render, as particles do, the data never needs to come back, and 0.12 ms of latency per frame is small. For 250K particles read on the CPU, a WASM kernel on the pool is 10× faster (0.011 ms at 12 threads, [threads.md](threads.md)).

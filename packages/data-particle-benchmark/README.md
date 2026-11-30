# data-particle-benchmark

Particle move benchmark across adobe/data's ECSs, `@adobe/ecs`, plain objects, simulated Horizon, MobX and Redux, against the raw memory floor, on one thread, on many and on the GPU.

1M particles, a quarter visible and enabled; each move adds velocity to position for that quarter. Every implementation is checked for correct positions on a few particles first, then runs in a node process of its own: warmed up, then timed move by move for two seconds.

This package is kept out of the pnpm workspace so MobX, Redux, AssemblyScript and Playwright are installed only here, and only when you set it up. It links the built `@adobe/data` and `@adobe/ecs`.

```sh
pnpm --filter @adobe/data build && pnpm --filter @adobe/ecs build   # from the repository root
cd packages/data-particle-benchmark
pnpm run setup        # pnpm install --ignore-workspace
pnpm bench            # every implementation; or: pnpm build && node scripts/bench.mjs "floor|ecs"
pnpm bench:gpu        # the @adobe/ecs GPU kernel, in headless Chromium
```

## Results

Apple M4 Max (12 performance and 4 efficiency cores, 16 hardware threads, 546 GB/s unified memory), node 24.22, 2026-11-30. 250K particles moved of 1M unless noted. **× floor** is each row's time per moved particle over the memory floor's: below 1× is faster than one thread can stream memory. Every run is kept in `results/<machine>.jsonl`; [`results/threads.md`](results/threads.md) and [`results/gpu.md`](results/gpu.md) have more on threads and the GPU.

| Implementation | Threads | Fastest ms | ns per moved particle | × floor | Notes |
|---|---:|---:|---:|---:|---|
| **memory floor** | 1 | 0.0471 | 0.188 | **1** | The 36 bytes a move touches per particle, streamed at one thread's copy bandwidth.\* |
| redux toolkit | 1 | 686 | 2,744 | 14,565 | Immer builds a draft proxy and copies every particle it touches, then freezes the result. |
| mobx shuffled | 1 | 623 | 2,492 | 13,227 | `mobx`, with the objects scattered in memory. |
| mobx | 1 | 250 | 1,000 | 5,308 | Each property read and write goes through an observable's tracking. |
| horizon simulated | 1 | 56.2 | 225 | 1,193 | Two map lookups by UUID per component and a new position object per move; its best case.\*\* |
| immutable objects shuffled | 1 | 40 | 160 | 849 | `immutable objects`, scattered. |
| immutable objects | 1 | 22 | 88 | 467 | A spread copy per moved particle: allocation and GC dominate. |
| objects shuffled | 1 | 19.4 | 77.6 | 412 | `objects`, scattered: a cache miss per particle. |
| redux | 1 | 19.4 | 77.6 | 412 | A new array and a spread copy per moved particle, one dispatch per move. |
| objects | 1 | 2.95 | 11.8 | 62.6 | Plain objects in allocation order, scanning all 1M particles' flags to move a quarter. |
| ecs row system | 1 | 0.655 | 2.62 | 13.9 | `@adobe/ecs` without `kernel`: per-row JS, as fast as the kernel run as JS. |
| ecs kernel js | 1 | 0.643 | 2.57 | 13.7 | The kernel as JS, as a page without cross-origin isolation runs it; 1.7× a plain JS loop. |
| baseline js | 1 | 0.382 | 1.53 | 8.11 | A JS loop over six packed f32 arrays: no store, no vectors. |
| data old-ecs native | 1 | 0.317 | 1.27 | 6.73 | Its typed arrays, a JS loop. |
| data ecs column | 1 | 0.305 | 1.22 | 6.48 | Column `get`/`set`, inlined by V8 to typed-array access. |
| data old-ecs column | 1 | 0.303 | 1.21 | 6.43 | As `data ecs column`. |
| data ecs native | 1 | 0.293 | 1.17 | 6.22 | Its typed arrays, a JS loop. |
| data ecs wasm | 1 | 0.19 | 0.76 | 4.03 | Scalar AssemblyScript kernel over its columns. |
| data old-ecs wasm | 1 | 0.19 | 0.76 | 4.03 | As `data ecs wasm`. |
| baseline wasm | 1 | 0.189 | 0.756 | 4.01 | Scalar AssemblyScript over bare arrays: one float per instruction. |
| data ecs wasm simd | 1 | 0.0591 | 0.236 | 1.25 | 4-wide SIMD AssemblyScript over its columns. |
| data old-ecs wasm simd | 1 | 0.0588 | 0.235 | 1.25 | As `data ecs wasm simd`. |
| baseline wasm simd | 1 | 0.0586 | 0.234 | 1.24 | 4-wide SIMD over bare arrays. |
| baseline wasm simd unrolled | 1 | 0.0571 | 0.228 | 1.21 | SIMD unrolled twice over bare arrays: the hand-written best. |
| data ecs wasm simd unrolled | 1 | 0.0568 | 0.227 | 1.21 | The stores add nothing measurable around their columns. |
| data old-ecs wasm simd unrolled | 1 | 0.0565 | 0.226 | 1.2 | As `data ecs wasm simd unrolled`. |
| **ecs kernel wasm** | **1** | **0.0566** | **0.226** | **1.2** | `@adobe/ecs` `kernel: true`: compiled from the plain row body, at parity with hand-written SIMD, 20% above the floor. |
| ecs kernel wasm | 2 | 0.0584 | 0.234 | 1.24 | One pool worker; the world's thread posts WASM chunks and waits rather than take one, so no gain.\*\*\* |
| ecs kernel wasm | 3 | 0.0311 | 0.124 | 0.66 | Two workers: 1.84×, now beyond one thread's bandwidth, each core streaming from its own caches. |
| ecs kernel wasm | 4 | 0.0236 | 0.0944 | 0.501 | 2.4×. |
| ecs kernel wasm | 5 | 0.0186 | 0.0744 | 0.395 | 3.1×. |
| ecs kernel wasm | 6 | 0.0157 | 0.0628 | 0.333 | 3.6×. |
| ecs kernel wasm | 7 | 0.0141 | 0.0564 | 0.299 | 4.1×; each step gains less as fixed dispatch cost grows as a share.\*\*\*\* |
| ecs kernel wasm | 8 | 0.0128 | 0.0512 | 0.272 | 4.5×. |
| ecs kernel wasm | 9 | 0.0121 | 0.0484 | 0.257 | 4.7×. |
| ecs kernel wasm | 10 | 0.0117 | 0.0468 | 0.248 | 4.9×. |
| ecs kernel wasm | 11 | 0.0113 | 0.0452 | 0.24 | 5.1×. |
| **ecs kernel wasm** | **12** | **0.0109** | **0.0436** | **0.231** | **Sweet spot, 5.25×:** one thread per performance core. 11 µs a move, of which dispatch is several. |
| ecs kernel wasm | 13 | 0.0115 | 0.046 | 0.244 | Workers spill onto efficiency cores; every run waits for its slowest piece. |
| ecs kernel wasm | 14 | 0.0114 | 0.0456 | 0.242 | As 13. |
| ecs kernel wasm | 15 | 0.0118 | 0.0472 | 0.251 | As 13. |
| ecs kernel wasm | 16 | 0.013 | 0.052 | 0.276 | The world's thread shares a core with a worker; median 0.093 ms, 7× its fastest. |
| ecs kernel gpu | GPU | 0.125 | 0.5 | 2.66 | `kernel: "gpu"` on the world's GPU copy, no readback. About 0.12 ms is fixed: submit and completion.\*\*\*\*\* |
| ecs kernel gpu, 1M moved of 4M | GPU | 0.205 | 0.205 | 1.09 | Breaks even with one CPU thread (0.225 ms in the same page). |
| ecs kernel gpu, 4M moved of 16M | GPU | 0.455 | 0.114 | 0.606 | 2.1× one CPU thread; each added particle 0.083 ns, ~430 GB/s, near the 546 GB/s memory limit. |

\* The floor is `TypedArray.set` over a working set the size of the moved particles' positions and velocities (6 MB, in cache), scaled from a copy's 24 bytes to a move's 36. No single-thread move can beat it; threads can, as each core streams its own share.

\*\* Horizon is emulated as in adobe/data's original perftest: UUID entities, a map of maps of immutable components, and a precomputed list of the visible and enabled entities.

\*\*\* `runner.ts`: the world's thread doesn't take a WASM chunk, since measured it finishes later than an idle worker. *N* threads are *N* − 1 workers moving rows.

\*\*\*\* Posting the task, waking workers from `Atomics.wait`, claiming pieces (8 per worker) and waiting for the last cost a few microseconds whatever the size; at 250K particles that is a large share of an 11 µs move. Larger workloads scale further, until the cores together reach the memory bandwidth they share.

\*\*\*\*\* Timed from `world.run` until `device.queue.onSubmittedWorkDone()`, in Playwright's headless Chromium (WebGPU adapter "apple metal-3"); the CPU comparisons in the GPU rows ran in the same page. Nothing is read back: the world keeps the GPU copy resident and reads rows back only when the CPU reads them. The GPU shares the CPU's unified memory, so a move this light, three adds per 36 bytes, is bandwidth-bound on both; the GPU's ceiling here is about 3× one CPU thread. More arithmetic per byte, or a discrete GPU's faster memory, widens the gap.

## Implementations

- **ecs**: `@adobe/ecs`. `kernel wasm` is a `kernel: true` system compiled to WASM; `kernel js` is the same kernel with `crossOriginIsolated` false; `row system` has no `kernel` flag; `kernel gpu` is `kernel: "gpu"`, a WGSL compute shader. Threads are the world's and a pool worker for each further one.
- **data old-ecs / data ecs**: `@adobe/data/old-ecs` and the `@adobe/data/ecs` store without transactions, through column `get`/`set`, their typed arrays, or the AssemblyScript kernels in `assembly/` over columns allocated in the kernels' memory.
- **baseline**: only the moved particles, as six packed f32 arrays with no store around them: a JS loop, or the AssemblyScript kernels.
- **objects**: plain mutable objects scanning every particle's flags; `immutable` replaces each moved one with a spread copy; `shuffled` scatters them in memory.
- **horizon simulated**: see \*\* above.
- **mobx**: each particle an observable object, moved in one `runInAction`.
- **redux**: a hand-written reducer returning a new array with spread copies of moved particles. **redux toolkit**: `createSlice` mutating an Immer draft, with development checks off.

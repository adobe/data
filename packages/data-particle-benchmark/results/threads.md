# @adobe/ecs particle move by thread count

Apple M4 Max (12 performance and 4 efficiency cores, 16 hardware threads), 48 GB, node 24.22, 2026-11-30. 1M particles over four archetypes; the move adds velocity to position for the 250K visible and enabled ones, a `kernel: true` system compiled to WASM. The world runs on one thread and starts a pool worker for each further thread.

| Threads | Pool workers | Fastest ms | Median ms | ns per moved particle | × memory floor | Speedup over 1 thread |
|---:|---:|---:|---:|---:|---:|---:|
| memory floor (1 thread) | | 0.0471 | 0.0542 | 0.188 | 1× | |
| raw arrays, WASM SIMD (1 thread) | | 0.0576 | 0.0657 | 0.231 | 1.22× | |
| 1 | 0 | 0.0572 | 0.0651 | 0.229 | 1.21× | 1× |
| 2 | 1 | 0.0584 | 0.0663 | 0.233 | 1.24× | 0.98× |
| 3 | 2 | 0.0311 | 0.0344 | 0.124 | 0.66× | 1.84× |
| 4 | 3 | 0.0236 | 0.024 | 0.0943 | 0.5× | 2.42× |
| 5 | 4 | 0.0186 | 0.019 | 0.0745 | 0.395× | 3.08× |
| 6 | 5 | 0.0157 | 0.016 | 0.0628 | 0.333× | 3.64× |
| 7 | 6 | 0.0141 | 0.0149 | 0.0563 | 0.299× | 4.06× |
| 8 | 7 | 0.0128 | 0.0137 | 0.0513 | 0.272× | 4.47× |
| 9 | 8 | 0.0121 | 0.0129 | 0.0483 | 0.256× | 4.73× |
| 10 | 9 | 0.0117 | 0.0127 | 0.0467 | 0.248× | 4.89× |
| 11 | 10 | 0.0113 | 0.0124 | 0.0452 | 0.24× | 5.06× |
| 12 | 11 | 0.0109 | 0.0122 | 0.0435 | 0.231× | 5.25× |
| 13 | 12 | 0.0115 | 0.0127 | 0.046 | 0.244× | 4.97× |
| 14 | 13 | 0.0114 | 0.0132 | 0.0457 | 0.242× | 5.02× |
| 15 | 14 | 0.0118 | 0.0154 | 0.0473 | 0.251× | 4.85× |
| 16 | 15 | 0.013 | 0.093 | 0.0518 | 0.275× | 4.4× |

The memory floor is the time one thread takes to stream the 36 bytes a move touches per particle (24 read, 12 written) at the copy bandwidth `TypedArray.set` reaches over the same working set.

## Why it performs as it does

- **One thread runs at memory speed.** The kernel the compiler emits matches hand-written, unrolled WASM SIMD over bare arrays, and both are within 21% of the copy floor. The rest is the add itself and the loop, not the ECS: the store adds nothing measurable around its columns.
- **The working set lives in cache.** The moved quarter's positions and velocities are 6 MB, which fits in a performance cluster's L2, so every run after the first streams from cache, not DRAM. The floor is measured the same way, which makes the two comparable.
- **Two threads are no faster than one, because the world's thread doesn't move rows.** With workers, a WASM kernel's rows go only to pool workers (`runner.ts`: the main thread finishes later than an idle worker, so it doesn't take a chunk). Two threads is one worker doing what the world's thread did alone, plus the hand-off.
- **Threads go below the single-thread floor** because each core streams its share from its own caches: aggregate bandwidth grows with cores. From 3 threads on, the floor no longer bounds the move.
- **Scaling flattens long before the core count.** At 12 threads a move takes 11 µs. Posting the task, workers waking from `Atomics.wait`, claiming 8 pieces each and the world waiting for the last of them are a few microseconds whatever the size, so at 250K particles they are a large and growing share. 11 workers give 5.25×, about half of linear; a larger workload would scale further.
- **Twelve threads is the best**, one per performance core: the world's thread and 11 workers.
- **Past 12, threads land on efficiency cores.** Claims let faster workers take more pieces, so the slow cores cost little at 13–15 threads, but every run still waits for the slowest piece. At 16 threads the world's thread shares a core with a worker and the median jumps to 0.093 ms, 7× its fastest: whenever the world's thread is descheduled, the run waits for it.

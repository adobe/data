# Guide

How to use the ECS, in chapters. Each chapter is its prose, `NN-name.md`, and a program, `NN-name.ts`, whose output is
`NN-name.out`. The [interactive guide](../../../ecs-guide) shows each chapter's prose beside its program, which you edit
and run in the browser.

- [Overview](00-overview.md)
- [Setup](00-setup.md)
- [Keys and declarations](00-keys.md)

## Basics

1. [Resources](01-resources.md)
2. [Entities, components and archetypes](02-entities.md)
3. [Systems](03-systems.md)
4. [Ticks and cadence](04-ticks.md)

## Intermediate

5. [Scheduling and composites](05-scheduling.md)
6. [Sync points](06-sync-points.md)
7. [Change filters and conditions](07-change-filters.md)
8. [Input](08-input.md)
9. [Queries](09-queries.md)
10. [Changes, exited and entered systems](10-changes-entered-exited.md)
11. [Traits, within and references](11-traits.md)

## Advanced

12. [Lookups](12-lookups.md)
13. [Indexes](13-indexes.md)
14. [Kernels](14-kernels.md)
15. [Reductions](15-reductions.md)
16. [GPU kernels and render systems](16-gpu.md)
17. [Hierarchies](17-hierarchies.md)
18. [Identity and ids](18-identity.md)
19. [Threads](19-threads.md)
20. [Shared components and where](20-shared.md)

## UI

21. [Animating elements](21-dom.md)
22. [Drawing on a canvas](22-canvas.md)

## Applications

23. [Plugins](23-plugins.md)

## Advanced optimizations

24. [Kernel fusing](24-fusing.md)

## Performance

- [Particle move benchmark](https://github.com/adobe/data/blob/main/packages/data-particle-benchmark/README.md): a bulk
  update on one thread, on every thread count and on the GPU, against the memory floor, adobe/data's earlier ECSs,
  plain objects, MobX and Redux.
- [ecs_benchmark](https://github.com/adobe/data/blob/main/ecs/packages/ecs-benchmark/README.md): the scenarios of a C++
  ECS benchmark suite, against EnTT, Flecs and its other C++ libraries, on one thread and on many.

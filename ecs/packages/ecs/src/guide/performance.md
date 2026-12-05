# Performance

How the ECS compares, measured:

- [Particle move benchmark](https://github.com/adobe/data/blob/main/packages/data-particle-benchmark/README.md): a bulk
  update on one thread, on every thread count and on the GPU, against the memory floor, adobe/data's earlier ECSs,
  plain objects, MobX and Redux.
- [ecs_benchmark](https://github.com/adobe/data/blob/main/ecs/packages/ecs-benchmark/README.md): the scenarios of a C++
  ECS benchmark suite, and a frame of changed components, against EnTT, Flecs and its other C++ libraries and Bevy,
  on one thread and on many, ranked overall.

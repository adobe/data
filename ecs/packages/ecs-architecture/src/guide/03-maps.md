# Architecture maps

An app's *architecture map* draws what the check reads: its features and layers, the components, resources and
indexes they declare, their systems, custom elements and plugins, and the links between them. Hovering a node shows
its file, linked to its line on GitHub. `Architecture.plugin()` from `@adobe/ecs-architecture/vite` draws it: the dev
server shows it at `/architecture/`, and every build writes it to `dist/architecture/`, beside the app. The map's
address holds its view, so a shared link opens it there.

What it draws is the app's document, which [`architectureOf(files, name)`](03-maps.ts#L16) makes from the same files
`check` reads: its `nodes`, each by an id naming its kind and where the source declares it, and each but the root
naming its `parent`, [printed here](03-maps.ts#L17-L19).

The samples' maps, built from their source:

- [Todos](../../ecs-todo-vanillajs/architecture/)
- [Voxel Editor](../../ecs-voxel-editor/architecture/)
- [GPU Particles](../../ecs-particles-webgpu/architecture/)
- [GPU Views](../../ecs-gpu-views/architecture/)
- [Transferred Sprites](../../ecs-transfers-canvas/architecture/)
- [Benchmark](../../ecs-benchmark/architecture/)
- [The map's viewer](../../ecs-architecture-viewer/architecture/)

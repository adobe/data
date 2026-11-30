---
glob: "**/ports/**"
---
- A port connects an outside source, device input, network, storage or timers, independent of this feature's markup: it imports `model` and `ports`, never `view`, `elements` or `@adobe/ecs-gpu`.
- It's handed its targets and predicates, through `PluginConfig`, never a widget's selector. It exports its plugin, `plugin` in `plugin.ts`.

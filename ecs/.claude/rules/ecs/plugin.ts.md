---
paths:
  - "**/plugin.ts"
---
<!-- Written by `ecs-architecture agents` from the rules of @adobe/ecs-architecture and @adobe/ecs: run it again, never edit. -->

- `plugin.ts` exports `plugin`, typed `Plugin` (`Plugin<"name">` for the `PluginConfig` names its `connect` reads): the one plugin of its layer, so named for its kind alone.
- Its `systems` lists its own layer's systems, never another layer's (whoever starts a ports plugin starts its model's beside it): those only it reaches are its parts, in `plugin/`; those others run or order against are public at the root. `Plugin.start` composes them. `connect` defines its elements and turns outside events into `world.run(system, input)`, returning what disconnects them.
- Another module imports it only through a namespace import of its layer's index, named for its feature and layer: `import * as TodosView from "../../todos/view/index.js"`, then `TodosView.plugin`; the root's layers are `AppView`, `AppModel`. Never `import { plugin }` from another layer.
- It holds no data logic: what reads or writes the world is a system.
- Only a view's or ports' plugin has a `connect`, and an event handler that runs a system is in one, never in an entry or a helper.
- A view's `connect` defines its elements by their layer's constant, `define(todosElements)`, never by writing tags.

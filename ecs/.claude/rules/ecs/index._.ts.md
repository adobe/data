---
paths:
  - "**/index.*.ts"
---
<!-- Written by `ecs-architecture agents` from the rules of @adobe/ecs-architecture and @adobe/ecs: run it again, never edit. -->

- `Index.create({ key: [cell], with: [...] })`, read by a system's `lookup`. Every structural change updates an index, so define one only for what a system's `with`, `not` and `where` can't do: look up by key, or read a set inside another system's body.

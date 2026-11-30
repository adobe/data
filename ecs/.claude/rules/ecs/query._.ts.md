---
paths:
  - "**/query.*.ts"
---
<!-- Written by `ecs-architecture agents` from the rules of @adobe/ecs-architecture and @adobe/ecs: run it again, never edit. -->

- A query exports a module-scope `Query.create({ ... })` or `Query.and(a, b)`, its type left inferred:
  `export const visible = Query.create({ with: [shown], not: [hidden] })`, in `query.visible.ts`. Annotated `Query`, it
  loses the declaration rows are typed by.
- Use it by spreading it into a declaration, beside the declaration's own fields: `components: { ...visible, changed: [done] }`,
  `lookup: { shown: { ...visible } }`, `Index.create({ key: [order], ...visible })`; `despawnWhere(visible)` takes it as it is.

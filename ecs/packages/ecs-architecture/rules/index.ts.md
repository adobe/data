---
glob: "**/index.ts"
---
- A component's `index.ts` only re-exports: `export * from "./<kind>.<name>.js"` for each root file, `export { name } from "./part/index.js"` for what a part passes up, and `export * from "./todo/todo.js"` for a TypeSpace.
- Other components import it, or a TypeSpace's `<name>.ts`, never a deep path or a private folder; a part never imports its parent.

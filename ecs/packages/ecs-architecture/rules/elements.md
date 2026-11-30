---
glob: "**/elements/**"
---
- Elements are plain custom elements: they import only `elements` and no `@adobe/*`; properties in, DOM events out.
- The layer owns its tags: it exports the elements a view defines, by their tags, as `constant.<feature>-elements.ts` exporting `<feature>Elements`, and never defines them itself.

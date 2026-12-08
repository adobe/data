# view

The map on the page: its `plugin` finds the page's `<architecture-map>`, its `surface`, and draws the document held on it
as it's loaded and as `focus` or `shownPlaces` changes, leaving out what's hidden in collapsed sub-features, a
feature's button expanding them. Each folder opens or folds as `folds` shows, a heading with nothing inside having no
caret; the map's layer toggles fold every folder of a layer. Folders flow left to right in their order, a feature's layers stacked top to
bottom; a module shows its interface in one column, its components, archetypes, resources and indexes, its elements, a row each of its systems and
its plugins, each group headed and by name; modules inside a module fold away. An archetype's TypeSpace is headed
by the archetype's name, `Todo`, and holds the archetype with its operations; hovering the archetype relates them. A folder shown alone has the
stubs of what its links reach outside it on its left, and a trail back to the root. Each place drawn, attached to its
node, is listed in `places`; `layout` counts the changes of layout that draw nothing again, a folder opened or folded, or
the map's geometry changed as the page zooms, the window resizes or a font loads, for what's drawn over the map.

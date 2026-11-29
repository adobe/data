# elements

The map's elements, which know nothing of the ECS: `<architecture-map>`, the page a map is drawn on, which turns the
pointer over its places into `map-hover` and `map-pin`, and its resting on a place's name into `map-peek`, and has a
toggle per layer, dispatching `layer-toggle`; `<map-folder>`, a folder that opens and folds while it has anything
inside, a feature's with a button expanding its sub-features; `<map-box>`, a bordered box; and `<map-row>`, a line of
a box, with ports where links join it.

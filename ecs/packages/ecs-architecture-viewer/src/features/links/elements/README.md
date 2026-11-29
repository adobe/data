# elements

`<map-links>`: the lines drawn over a map between the places they join, which knows nothing of the ECS. It's given
each line's points, kind and groups, and the ports on boxes' borders lines pass through; it draws the hot group's lines
thick, in front, every line stacked under the pointer while it's on one, and a port's lines while it's on the port.

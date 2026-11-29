# model

The app's foundation: a document held as entities, one per node, which every feature reads.

- `mapDocumentOf` takes a document as `@adobe/ecs-architecture` writes it, its nodes by id, and lists its nodes as
  `MapNode`s, the form the world takes: a `MapDocument`.
- `loadDocument` spawns each node as an entity holding its `nodeId`, its facts as `node`, its place in the document's list as `sequence`, the entity holding it as
  `parent`, and its `neighbours`: what it refers to, what refers to it, and the event field a listener gives a system's
  input field. `loaded` holds the app's name, source folder and root.
- `byNodeId` finds a node's entity by its id, and `allNodes` lists every node in the document's order.

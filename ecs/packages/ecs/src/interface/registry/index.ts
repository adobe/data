// © 2026 Adobe. MIT License. See /LICENSE for details.
/** What registration recorded, for the implementation to read. Not part of the public interface. */
export type { AnyDeclaration } from './declarations.js';
export { schemaOf, threadOfDeclaration } from './declarations.js';
export type { Kind } from './names.js';
export { declarationOf, declaresTrait, declaredOf, firstKeyOf, keyOfId, keysVersion, kindOf, labelOf, newestKeyOf, whyUnregistered } from './names.js';
export type { Item } from './program.js';
export { definitionOf, syncSystemOf, syncSystemsOf, membersOf, requireDefinition } from './program.js';
export type { Schedule } from './schedule.js';
export { accessOf, isLeaf, isObserver, reducedBy, scheduleOf } from './schedule.js';
export type { Placed } from './threads.js';
export { threadOf } from './threads.js';
export { isTrait } from './traits.js';
export { idOfKey } from './ids.js';
export { isWorldWritten } from './written.js';
export { sameDeclaration } from './names.js';
export { firstItemOf, identifiedItems, idOfItem, idOrNull, itemOfId, sameItem } from './items.js';
export { allowsNull, conditional, isStruct } from './schemas.js';
export { isReduction, reductionOperators } from './reduction.js';
export type { Definition } from '../system/definition.js';
export type { Leaf } from '../system/leaf.js';
export type { Composite } from '../system/composite.js';
export type { SyncSystem } from '../system/sync-system.js';
export { archetypeIndexKey, internArchetype, type Interned } from './archetypes.js';
export { indexDefinitionOf, indexOfLookup, lookupKeysOf, orderKeysOf, watchedBy, watchesEntries } from './indexes.js';
export type { Created as IndexDefinition } from '../indexes/created.js';
export type { Declaration as IndexDeclaration } from '../indexes/declaration.js';
export { queryDefinitionOf, requireArchetypeQuery, type Created as QueryDefinition } from '../query/declaration.js';

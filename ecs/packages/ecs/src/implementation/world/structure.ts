// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from './archetype.js';
import type { Holders } from './holders.js';
import { keptWithin } from './within.js';
import { noteEdge } from './reclaim.js';

/**
 * A world's structure beyond its archetypes: its `within` declarations, the closure each archetype maps to, and its
 * references, with the holders of each target. Empty until `within` or references are used, and every sync-point step
 * it adds is gated on that.
 */
export type Structure = {
    /** Whether some component is declared within a host, so an archetype's closure can differ from it. */
    within: boolean;
    /** By component id: the host of a component declared within one, or -1. */
    readonly hosts: number[];
    /** By host id: the components declared within it. */
    readonly dependents: number[][];
    /** By component id: 0, or the kind of reference it holds (`owner`, then `weak`). */
    readonly references: number[];
    /** Components holding references. */
    readonly referenceIds: number[];
    /** By reference component id: the holders of each target. */
    readonly holders: (Holders | undefined)[];
    /** By archetype id: the archetype id of its closure, or -1 until computed. */
    readonly closures: number[];
};

export const owner = 1;
export const weak = 2;

export const createStructure = (): Structure => ({
    within: false, hosts: [], dependents: [], references: [], referenceIds: [], holders: [], closures: [],
});

/**
 * The archetype an entity with `archetype`'s components ends up in once components whose host is absent are dropped.
 * Computed once per archetype, at sync points.
 */
export const closureOf = (structure: Structure, archetype: Archetype, archetypeOf: (components: readonly number[], shared: readonly (number | undefined)[]) => Archetype, archetypes: readonly Archetype[]): Archetype => {
    if (archetype.resource || !structure.within) return archetype;
    const cached = structure.closures[archetype.id] ?? -1;
    if (cached >= 0) return archetypes[cached];
    // Shared values are by component id, so those of components kept stay theirs.
    const closed = archetypeOf(keptWithin(archetype.components, structure.hosts), archetype.shared);
    structure.closures[archetype.id] = closed.id;
    noteEdge(structure.closures, archetype.id, undefined, archetype, closed);
    return closed;
};

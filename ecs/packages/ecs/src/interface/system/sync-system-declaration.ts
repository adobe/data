// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Lookup } from './access.js';
import type { ArchetypeWhere } from '../query/where.js';
import type { System } from './system.js';
import type { Resource } from '../resource/resource.js';
import type { Traits } from '../trait/types.js';
import type { BuiltIn } from '../trait/key.js';

/** A sync system, as `System.changes`, `System.exited` and `System.entered` type them: one `run` never takes. */
export type SyncSystemValue = System<never>;

/**
 * What every sync system (changes, exited and entered) declares. What its body reads of its row and lookups, and reads
 * and writes of resources, the build infers; resource writes take the sync point's tick, so each system sees them
 * once. `before` and `after` order it with other sync systems added to the same world.
 */
type Shared = {
    /** Read-only access to other entities, as they are when it runs: before the sync point applies, or for an entered system after. */
    readonly lookup?: { readonly [name: string]: Lookup };
    readonly before?: readonly SyncSystemValue[];
    readonly after?: readonly SyncSystemValue[];
};

/**
 * An exited system, which runs for each entity that stops matching its query, or an entered system, which runs for each
 * that starts to. Its `optional` components, which never decide either, its row reads where the entity has them.
 */
export type Declaration = Shared & {
    /** Components it requires, which its row holds. */
    readonly with?: readonly Component.Key[];
    /** Components it excludes. */
    readonly not?: readonly Component.Key[];
    /** Whole values of shared components, keeping it to the archetypes holding them; each one required too. */
    readonly where?: ArchetypeWhere;
    readonly optional?: readonly Component.Key[];
};

/** A trait of your own, which watches every component and resource declaring it. */
export type OwnTrait = Exclude<keyof Traits<never>, BuiltIn>;

/**
 * A changes system, which sees each sync point's structural changes to the components it watches, the resources it
 * watches written since its last sync point, and the components it watches written through rows since then. By default it watches every component but
 * an object a joined thread fills, and no resource. `watch` lists components, resources and traits of your own, or,
 * as an object, every component (`components: true`) or those listed, beside the resources listed. A trait watches each
 * component and resource declaring it, as each registers, but those the default leaves out and resources on another
 * thread.
 */
export type ChangesDeclaration = Shared & {
    readonly watch?: readonly (Component.Key | Resource.Key | OwnTrait)[] | {
        readonly components: true | readonly (Component.Key | OwnTrait)[];
        readonly resources: readonly (Resource.Key | OwnTrait)[];
    };
};

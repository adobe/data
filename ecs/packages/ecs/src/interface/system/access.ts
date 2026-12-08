// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Resource } from '../resource/resource.js';
import type { Condition } from '../resource/condition.js';
import type { Index } from '../indexes/index-type.js';
import type { Shared } from '../component/value.js';
import type { ReadResources } from './body.js';
import type { ArchetypeWhere } from '../query/where.js';

/**
 * The entities a system runs over: those with every component in `with`, `added` and `changed` and each `where` names,
 * none in `not`, and each shared value `where` gives; every entity without them. Spreading a query gives its `with`,
 * `not` and `where`. What its body reads and writes of them the build infers from the body.
 */
export type ComponentAccess = {
    /** Components it requires, which its row holds. */
    readonly with?: readonly Component.Key[];
    /** Components it excludes. */
    readonly not?: readonly Component.Key[];
    /** Whole values of shared components, keeping it to the archetypes holding them; each one required too. */
    readonly where?: ArchetypeWhere;
    /** Components its rows hold where an entity has them, `undefined` where it doesn't; they never narrow what it matches. */
    readonly optional?: readonly Component.Key[];
    /** Passes rows where any of these were added since the system last ran. */
    readonly added?: readonly Component.Key[];
    /** Passes rows where any of these may have changed since the system last ran. */
    readonly changed?: readonly Component.Key[];
    /**
     * Keeps the system to the archetypes whose shared components' values each predicate returns true for, each one
     * required as `with` requires it. A predicate reads its value and the world's resources, never anything
     * else that may change, and runs as written on the thread that runs the system, once per archetype as it appears and
     * again whenever a resource it reads changed. With change filters, an archetype it skipped keeps its rows unseen
     * until it passes again.
     */
    readonly filter?: { readonly [K in Shared]?: (value: Component<K>, context: { readonly resources: ReadResources }) => boolean };
    /**
     * Takes its row whole, as a body passing it on does, where the build can't follow how it's used: every member counts
     * as written, for order, conflicts and placement, but references and shared components, which change only through
     * commands, as read. Without it, a body whose row the build can't follow fails the build.
     */
    readonly whole?: true;
};

/** A lookup by entity's query: what an entity it finds has, lacks and may have. */
type ByEntity = {
    readonly with?: readonly Component.Key[]; readonly not?: readonly Component.Key[]; readonly where?: ArchetypeWhere;
    readonly optional?: readonly Component.Key[]; readonly changed?: readonly Component.Key[]; readonly index?: never;
};

/**
 * Read-only access to other entities: by entity, those with every component in `with` and each `where` names, none in
 * `not`, and each shared value `where` gives, its `optional` components read where an entity has them; or through an
 * index by key, whose rows hold what every entity the index holds has. What the body reads of them the build infers. A
 * lookup by entity's `changed` names components it requires, whose changes its row's `changed` reports, and an index
 * lookup's those of its rows. Both report as a system's `changed` filter does; its system can't write a key part or
 * what it reads.
 */
export type Lookup =
    | ByEntity & { readonly write?: never }
    | {
        readonly index: Index; readonly changed?: readonly Component.Key[];
        readonly with?: never; readonly not?: never; readonly where?: never; readonly optional?: never; readonly write?: never;
    };

/**
 * A system's lookup. A lookup by entity's `write` names components the row it finds holds writable, each required as
 * `with` requires it: assigning one replaces its value in that entity and stamps only that row changed. Its system's
 * own rows neither read nor write them, and it's ordered as writing them in every entity it may find.
 *
 * An index lookup's `changed: true` makes the index a change filter, as a resource in `changed` is: every row passes
 * when an entity entered or left the index, or moved to another key or position in it, since the system last ran. A
 * system whose only change filters these are runs only then, skipped before its body otherwise, as when a condition
 * fails, keeping its `lastRun`. Its lists' `changed` then reports those changes alone. Only on the world's thread.
 */
export type SystemLookup =
    | Lookup
    | ByEntity & { readonly write?: readonly Component.Key[] }
    | { readonly index: Index; readonly changed: true; readonly write?: never };

/**
 * The parent each row's values flow down from: the entity its `through` reference names, read before the row. Rows
 * run parent first, so a parent's value is the one written earlier in the same run. The context's `up` holds the
 * parent's values the body reads, or null for a row without a parent or whose parent lacks one of them.
 */
export type Up = { readonly through: Component.With<"reference"> };

/** The resources a system filters and is conditioned on; what its body reads, writes and reduces the build infers. */
export type ResourceAccess = {
    /** Passes every row when any of these changed since the system last ran. */
    readonly changed?: readonly Resource.Key[];
    /** Runs only while each of these is neither `null` nor `false`, and reads it as such. Otherwise it's skipped, successfully. */
    readonly is?: readonly Condition[];
    /** Runs only while each of these is `null` or `false`. Otherwise it's skipped, successfully. */
    readonly not?: readonly Condition[];
};

/** A key, as the world takes declarations: their lists come from the build, untyped. */
type Key = symbol;

/**
 * What a system reads and writes, as the world takes it: the build's inferred access joined with its declaration.
 * Matches every component in `read`, `write`, `has`, `added` and `changed` but those in `optional`, and excludes `not`.
 */
export type ComponentLists = {
    /** Members its rows hold only where an entity has them; those it uses are in `read` or `write` too. */
    readonly optional?: readonly Key[];
    readonly read?: readonly Key[];
    readonly write?: readonly Key[];
    readonly has?: readonly Key[];
    readonly not?: readonly Key[];
    readonly added?: readonly Key[];
    readonly changed?: readonly Key[];
    /** Its `where`, by shared component: a value, or a predicate of it and the resources. Its keys are in `has` or `read`. */
    readonly where?: { readonly [key: symbol]: unknown };
    /** The resources its `where`'s predicates read, which the build infers: when one changed, they're evaluated again. */
    readonly whereReads?: readonly Key[];
    /** Whether it takes its row whole, as its declaration said. */
    readonly whole?: true;
};

/** A lookup as the world takes it, with what its body reads of its rows in `read`. */
export type LookupLists =
    | {
        readonly read?: readonly Key[]; readonly has?: readonly Key[]; readonly optional?: readonly Key[]; readonly not?: readonly Key[]; readonly changed?: readonly Key[];
        /** What it writes of the rows it finds, each in `read` too. */
        readonly write?: readonly Key[];
        /** Whole values of shared components the archetype of an entity it finds holds. */
        readonly where?: { readonly [key: Key]: unknown };
    }
    | { readonly index: Index; readonly read?: readonly Key[]; readonly changed?: readonly Key[] };

export type SystemLookupLists = LookupLists | { readonly index: Index; readonly read?: readonly Key[]; readonly changed: true };

export type UpLists = { readonly through: Key; readonly read?: readonly Key[] };

/** A system's resources as the world takes them. */
export type ResourceLists = {
    readonly read?: readonly Key[];
    readonly write?: readonly Key[];
    readonly reduce?: readonly Key[];
    readonly changed?: readonly Key[];
    readonly is?: readonly Key[];
    readonly not?: readonly Key[];
};

/** The components a system's commands name, by kind, and whether it despawns, as the build inferred them. */
export type CommandLists = {
    readonly spawn?: readonly Key[];
    readonly add?: readonly Key[];
    readonly remove?: readonly Key[];
    readonly despawn?: true;
};

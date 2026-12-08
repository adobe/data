// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { CompiledSystem } from "@adobe/ecs-architecture";

/**
 * A node of a document as the world holds it: its id, kind, name, its parent's id, where the source declares it, and
 * the facts of its kind, each named as the document names it, but a listener's runs, its `calls`.
 */
export type MapNode = {
    readonly id: string;
    readonly kind: "folder" | "component" | "resource" | "index" | "archetype" | "system" | "element" | "property" | "event" | "field" | "plugin" | "connect" | "definitions" | "listener";
    readonly name: string;
    readonly parent?: string;
    readonly file?: string;
    readonly line?: number;
    readonly doc?: string;
    readonly source?: string;
    /** A folder's: whether it's a module, a feature's layer, and its place among its siblings. */
    readonly module?: boolean;
    readonly layer?: boolean;
    readonly order?: number;
    /** A component's, resource's, property's, event's or field's type, as written. */
    readonly type?: string;
    /** The object type a property's, field's or system's input type names, an event's detail names, expanded. */
    readonly expanded?: string;
    /** What other modules may do with a component or resource, by its `public` trait. */
    readonly public?: boolean | "read" | "write";
    /** Whether a component's, resource's index's or archetype's module exports it from its public files. */
    readonly exported?: boolean;
    /** An index's: the components it's keyed by, in order, and whether it's sorted and unique. */
    readonly key?: readonly string[];
    readonly sorted?: boolean;
    readonly unique?: boolean;
    /** An archetype's components, in order, and the systems spawning it. */
    readonly members?: readonly string[];
    readonly spawnedBy?: readonly string[];
    /** An archetype's TypeSpace, the folder holding it, and its operations, the systems and indexes the TypeSpace declares. */
    readonly typeSpace?: string;
    readonly operations?: readonly string[];
    /**
     * A system's: how it runs, what it matches, each part as written, a query it spreads by its name, the indexes it
     * looks up, each `changed` where it watches it, its group's members and input's fields, and what it uses. An index's
     * query lists the component ids of its `with` and `not`.
     */
    readonly runs?: string;
    readonly query?: { readonly with: readonly string[]; readonly not: readonly string[]; readonly where?: boolean };
    readonly lookups?: readonly { readonly index: string; readonly changed: boolean }[];
    readonly group?: readonly string[];
    readonly inputType?: string;
    readonly input?: readonly string[];
    readonly reads?: readonly string[];
    readonly writes?: readonly string[];
    readonly adds?: readonly string[];
    readonly removes?: readonly string[];
    readonly deletes?: readonly string[];
    /** What the build compiles a system to, where it compiles to anything. */
    readonly compiled?: CompiledSystem;
    /** An element's tag and the element it extends. */
    readonly tag?: string;
    readonly extends?: string;
    /** Whether a property may be read, and set. */
    readonly get?: boolean;
    readonly set?: boolean;
    /** An event's fields. */
    readonly fields?: readonly string[];
    /** A connect's elements constants and the plugins it connects. */
    readonly defines?: readonly string[];
    readonly connects?: readonly string[];
    /** An elements constant's elements. */
    readonly tags?: readonly string[];
    /**
     * A listener's event's name, the events of that name, and the systems it runs, each with the values of its input's
     * fields, and its name where the document doesn't hold it.
     */
    readonly event?: string;
    readonly events?: readonly string[];
    readonly calls?: readonly { readonly system: string; readonly name?: string; readonly fields: readonly { readonly field: string; readonly value: string }[] }[];
};

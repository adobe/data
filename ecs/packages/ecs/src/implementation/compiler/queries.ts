// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { CallExpression, Expression, Node, ObjectExpression } from 'estree';
import { resolveBinding, resolveExport, type Link, type Resolved } from './link.js';
import type { Module, ModuleBinding } from './module-scope.js';

/** One of a query's lists, `with` or `not`, or one key its `where` names, with the module it's written in. */
export type QueryPart =
    | { readonly kind: "with" | "not"; readonly node: Expression; readonly module: Module }
    | { readonly kind: "where"; readonly node: Expression; readonly module: Module };

/**
 * What a query or a site's declaration declares, each part where it's written: those `Query.create` or the
 * declaration declares, both queries' for `Query.and`, and those of the queries a declaration spreads. `unlinked` when it's imported and the build doesn't link imports, so it can't be read; or why the
 * compiler can't read it.
 */
export type FollowedQuery = { readonly parts: readonly QueryPart[] } | { readonly unlinked: true } | { readonly error: string };

const advice = "declare it as Query.create({ ... }) or Query.and(a, b) in a module-scope const, or write its with, not and where in place";

/** The names of a member chain of identifiers, `A.B.C`, outermost first; null for any other node. */
const chain = (node: Node): readonly string[] | null => {
    if (node.type === "Identifier") return [node.name];
    if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
    const object = chain(node.object);
    return object === null ? null : [...object, node.property.name];
};

/** The package's module `Query` is the namespace of, in any copy, without `src/` or `dist/` and its extension. */
const queryModule = "interface/query/index";

/** What a name reaches: the package's `Query`, a module namespace, or anything else. */
type Reached = { readonly kind: "query" } | { readonly kind: "namespace"; readonly file: string } | null;

/** What a module namespace is: the package's `Query` itself, or another module's. */
const namespaceAt = (link: Link, file: string): Reached =>
    link.packages.packagePathOf(file) === queryModule ? { kind: "query" } : { kind: "namespace", file };

/**
 * What `file` exports as `name` reaches, through re-exports and `export *` of modules outside the package. The package's
 * own modules aren't read: the package's `Query` is its export of that name from its root or its module.
 */
const exportedBy = (link: Link, file: string, name: string, seen: Set<string>): Reached => {
    if (link.packages.packagePathOf(file) !== null) return name === "Query" && link.packages.namespaceCopyOf(file, "Query") !== null ? { kind: "query" } : null;
    const key = `${file}\0${name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const module = link.module(file);
    if ("error" in module) return null;
    const exported = module.exports.get(name);
    if (exported !== undefined) {
        if (exported.kind === "local") {
            const binding = module.bindings.get(exported.local);
            return binding === undefined ? null : boundTo(link, module, binding, seen);
        }
        const target = link.resolve(exported.specifier, file);
        if (typeof target !== "string") return null;
        return exported.kind === "namespace" ? namespaceAt(link, target) : exportedBy(link, target, exported.imported, seen);
    }
    for (const star of module.stars) {
        const target = link.resolve(star, file);
        const found = typeof target === "string" ? exportedBy(link, target, name, seen) : null;
        if (found !== null) return found;
    }
    return null;
};

/** What a binding of `module` reaches through its import. */
const boundTo = (link: Link, module: Module, binding: ModuleBinding, seen: Set<string>): Reached => {
    if (binding.kind !== "import" && binding.kind !== "importNamespace") return null;
    const file = link.resolve(binding.specifier, module.file);
    if (typeof file !== "string") return null;
    return binding.kind === "importNamespace" ? namespaceAt(link, file) : exportedBy(link, file, binding.imported, seen);
};

/**
 * Whether a call is `Query.create(...)` or `Query.and(...)` of the package's `Query`, however `module` reaches it: imported
 * under any name, through re-exports, or as a namespace's member: which of them, or null. Without a link, which the
 * build reads no imports through, a `Query` imported under that name is taken as the package's.
 */
const queryCall = (node: CallExpression, module: Module, link: Link | null): "create" | "and" | null => {
    const names = chain(node.callee);
    if (names === null || names.length < 2) return null;
    const method = names[names.length - 1];
    if (method !== "create" && method !== "and") return null;
    const [first] = names;
    const binding = first === undefined ? undefined : module.bindings.get(first);
    if (binding === undefined) return null;
    if (link === null) {
        const named = names.length === 2
            ? binding.kind === "import" && binding.imported === "Query"
            : binding.kind === "importNamespace" && names[names.length - 2] === "Query";
        return named ? method : null;
    }
    let reached = boundTo(link, module, binding, new Set());
    for (let index = 1; index < names.length - 1; index++) {
        const member = names[index];
        reached = reached?.kind === "namespace" && member !== undefined ? exportedBy(link, reached.file, member, new Set()) : null;
    }
    return reached?.kind === "query" ? method : null;
};

const propertyName = (key: Node): string | null =>
    key.type === "Identifier" ? key.name : key.type === "Literal" && typeof key.value === "string" ? key.value : null;

/** A declaration's parts by field: each field's own, for a field given; a later one replaces an earlier, as in JavaScript. */
type Fields = { with?: readonly QueryPart[]; not?: readonly QueryPart[]; where?: readonly QueryPart[] };

const isExpression = (node: Node): node is Expression => node.type !== "ObjectPattern" && node.type !== "ArrayPattern" && node.type !== "RestElement" && node.type !== "AssignmentPattern";

/**
 * The parts an object literal declares of the entities it matches: its `with`, `not` and `where`, and those of each
 * query or declaration it spreads, a later field replacing an earlier one; its other fields aren't read. Or why the
 * compiler can't read them.
 */
const declared = (declaration: ObjectExpression, module: Module, home: Module, link: Link | null, reference: string, seen: Set<string>): FollowedQuery => {
    const fields: Fields = {};
    for (const property of declaration.properties) {
        if (property.type === "SpreadElement") {
            const spread = followed(property.argument, module, home, link, reference, seen);
            if (!("parts" in spread)) return spread;
            for (const kind of ["with", "not", "where"] as const) fields[kind] = spread.parts.filter(part => part.kind === kind);
            continue;
        }
        const name = property.computed ? null : propertyName(property.key);
        if (name === "with" || name === "not") {
            if (!isExpression(property.value)) return { error: `${name} is a list of components` };
            fields[name] = [{ kind: name, node: property.value, module }];
            continue;
        }
        if (name !== "where") continue;
        const where = property.value;
        if (where.type !== "ObjectExpression") return { error: "where is an object literal, which the compiler reads" };
        const parts: QueryPart[] = [];
        for (const entry of where.properties) {
            if (entry.type === "SpreadElement" || !entry.computed) return { error: "where names each component as a computed key, [component]" };
            parts.push({ kind: "where", node: entry.key, module });
        }
        fields.where = parts;
    }
    return { parts: [...fields.with ?? [], ...fields.not ?? [], ...fields.where ?? []] };
};

const followed = (node: Node, module: Module, home: Module, link: Link | null, reference: string, seen: Set<string>): FollowedQuery => {
    if (node.type === "CallExpression") {
        const call = queryCall(node, module, link);
        if (call === "create") {
            const [declaration] = node.arguments;
            if (node.arguments.length !== 1 || declaration?.type !== "ObjectExpression") return { error: "Query.create takes its declaration as an object literal, which the compiler reads" };
            return declared(declaration, module, home, link, reference, seen);
        }
        if (call === "and") {
            const [a, b] = node.arguments;
            if (node.arguments.length !== 2 || a === undefined || b === undefined || a.type === "SpreadElement" || b.type === "SpreadElement") return { error: "Query.and takes two queries" };
            const left = followed(a, module, home, link, reference, seen);
            if (!("parts" in left)) return left;
            const right = followed(b, module, home, link, reference, seen);
            return "parts" in right ? { parts: [...left.parts, ...right.parts] } : right;
        }
    }
    if (node.type === "ObjectExpression") return declared(node, module, home, link, reference, seen);
    const names = chain(node);
    if (names === null) return { error: reference === "" ? `the query is computed where it's used, so the compiler can't read it; ${advice}` : `${reference} is computed when ${module === home ? "this module" : module.file} runs, so the compiler can't read its query; ${advice}` };
    const [first, ...members] = names;
    const at = names.join(".");
    const binding = first === undefined ? undefined : module.bindings.get(first);
    if (first === undefined || binding === undefined) return { error: `${first ?? at} isn't bound at module scope, so the compiler can't read its query; ${advice}` };
    if (members.length === 0) return follow(first, binding, module, home, link, at, seen);
    if (binding.kind !== "importNamespace") return { error: `${first} isn't a module namespace, so ${at} isn't a query the compiler can read` };
    if (link === null) return { unlinked: true };
    let resolved = resolveBinding(link, module, first, binding);
    for (const member of members) {
        if (resolved.kind !== "namespace") return { error: `${at} isn't a query the compiler can read` };
        resolved = resolveExport(link, resolved.file, member);
    }
    return followResolved(resolved, home, link, at, seen);
};

const followResolved = (resolved: Resolved, home: Module, link: Link, reference: string, seen: Set<string>): FollowedQuery => {
    switch (resolved.kind) {
        case "error": return { error: `${reference} can't be read: ${resolved.error}` };
        case "namespace": return { error: `${reference} is a module namespace, not a query` };
        case "binding": return follow(resolved.name, resolved.binding, resolved.module, home, link, reference, seen);
    }
};

/** Follows a binding to the query its constant holds, through imports and constants naming another. */
const follow = (name: string, binding: ModuleBinding, module: Module, home: Module, link: Link | null, reference: string, seen: Set<string>): FollowedQuery => {
    const identity = `${module.file}\0${name}`;
    if (seen.has(identity)) return { error: `${reference} refers to itself` };
    seen.add(identity);
    const result = followBinding(name, binding, module, home, link, reference, seen);
    // Only a constant on the path to itself refers to itself; a query both sides of a Query.and name is read twice.
    seen.delete(identity);
    return result;
};

const followBinding = (name: string, binding: ModuleBinding, module: Module, home: Module, link: Link | null, reference: string, seen: Set<string>): FollowedQuery => {
    switch (binding.kind) {
        case "const": return followed(binding.init, module, home, link, reference, seen);
        case "import": case "importNamespace":
            if (link === null) return { unlinked: true };
            return followResolved(resolveBinding(link, module, name, binding), home, link, reference, seen);
        case "function": case "other":
            return { error: `${reference} isn't a module-scope const, so the compiler can't read its query; ${advice}` };
    }
};

/**
 * What `node` of `module` declares of the entities it matches: a site's declaration written in place, by its `with`,
 * `not` and `where` and the queries it spreads, or a query: a `Query.create({ ... })` or `Query.and(a, b)`, or a
 * module-scope constant holding one or a declaration, of `module` or imported through any re-exports and namespaces,
 * or naming another.
 * Throws a `Pending` while `link` loads a module it needs.
 */
export const followQuery = (node: Node, module: Module, link: Link | null): FollowedQuery => followed(node, module, module, link, "", new Set());

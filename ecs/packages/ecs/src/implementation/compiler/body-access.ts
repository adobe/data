// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node, ObjectExpression, Pattern } from 'estree';
import { children, declaredIn, patternNames } from './estree.js';
import type { ModuleScope } from './module-scope.js';

/** Keys read and written, and those changed inside their values (`row[k].a = 1`), which registration judges by kind. */
type Access = { readonly read: ReadonlySet<string>; readonly write: ReadonlySet<string>; readonly mutate: ReadonlySet<string> };

/** The keys a body reads, writes and contributes to, by module-scope binding name; null where the body doesn't show every use. */
export type Used = {
    readonly query: Access | null;
    /** Where and why the build lost track of the row, unless the declaration takes it whole on purpose. */
    readonly rowLost?: { readonly at: Node; readonly why: string };
    readonly resources: (Access & { readonly reduce: ReadonlySet<string> }) | null;
    /** The components read from each lookup's results, by lookup name: null for one whose results aren't followed. */
    readonly lookups: ReadonlyMap<string, ReadonlySet<string> | null> | null;
    /** The components read from `up`. */
    readonly up: ReadonlySet<string> | null;
    /** Where the body changes something inside a component a lookup writes, which it writes only whole. */
    readonly lookupChanged?: { readonly at: Node; readonly key: string };
    /**
     * What its commands name, by kind: keys and lists of keys, as their module-scope bindings; whether it despawns.
     * Null where the body passes its commands on, aliases them, or names what they take otherwise.
     */
    readonly commands: Commanded | null;
};

type Commanded = { readonly spawn: ReadonlySet<string>; readonly add: ReadonlySet<string>; readonly remove: ReadonlySet<string>; readonly despawn: boolean };

const unknownAt = (at: Node, why: string): Used => ({ query: null, rowLost: { at, why }, resources: null, lookups: null, up: null, commands: null });

/** Whether `node`, a child of `parent`, names a property or label, or declares a binding, rather than referring to one. */
const isName = (node: Node, parent: Node | undefined): boolean => {
    switch (parent?.type) {
        case "MemberExpression": return parent.property === node && !parent.computed;
        case "Property": return parent.key === node && !parent.computed && !parent.shorthand;
        case "MethodDefinition": case "PropertyDefinition": return parent.key === node && !parent.computed;
        case "LabeledStatement": case "BreakStatement": case "ContinueStatement": return true;
        case "VariableDeclarator": return parent.id === node;
        default: return false;
    }
};

type Use = { readonly read: boolean; readonly write: boolean; readonly mutate?: true };

const read: Use = { read: true, write: false };
const written: Use = { read: false, write: true };
const mutated: Use = { read: true, write: false, mutate: true };

/**
 * How `member`, a `name[key]` expression, is used: read, written, or both; null when it's deleted. A target of a
 * destructuring assignment, or of a `for…of` or `for…in` loop, is written; a pattern in a declaration only binds names.
 */
const useOf = (member: Node, parent: Node | undefined, grandparent: Node | undefined): Use | null => {
    switch (parent?.type) {
        case "AssignmentExpression":
            return parent.left !== member ? read : { read: parent.operator !== "=", write: true };
        case "UpdateExpression": return { read: true, write: true };
        case "UnaryExpression": return parent.operator === "delete" ? null : read;
        case "ArrayPattern": case "RestElement": return written;
        case "AssignmentPattern": return parent.left === member ? written : read;
        case "ForInStatement": case "ForOfStatement": return parent.left === member ? written : read;
        case "Property": return parent.value === member && grandparent?.type === "ObjectPattern" ? written : read;
        default: return read;
    }
};

/**
 * How `member`, a `name[key]` expression, is used where `ancestors` ends with its parent: as `useOf` says, and changed
 * in place when something inside its value is written (`row[key].a.b = 1`, `delete row[key].a`, `[row[key][0]] = pair`):
 * an object changes so, while a data value, replaced whole, can't, which registration tells apart by its kind.
 */
const deepUseOf = (member: Node, ancestors: readonly Node[], at: number): Use | null => {
    let inner = member;
    let index = at;
    for (let parent = ancestors[index]; parent?.type === "MemberExpression" && parent.object === inner; parent = ancestors[index]) {
        inner = parent;
        index--;
    }
    const use = useOf(inner, ancestors[index], ancestors[index - 1]);
    if (inner === member) return use;
    return use === null || use.write ? mutated : read;
};

/** Whether a lookup result `value`, a child of `parent`, is only tested: compared with null, or used as a condition. */
const isTested = (value: Node, parent: Node | undefined): boolean => {
    switch (parent?.type) {
        case "BinaryExpression": {
            const other = parent.left === value ? parent.right : parent.left;
            return ["===", "!==", "==", "!="].includes(parent.operator) && other.type === "Literal" && other.value === null;
        }
        case "IfStatement": case "ConditionalExpression": case "WhileStatement": return parent.test === value;
        case "UnaryExpression": return parent.operator === "!";
        case "LogicalExpression": return parent.operator === "&&" && parent.left === value;
        default: return false;
    }
};

const isFunctionBody = (node: Node): node is Node & { readonly type: "ArrowFunctionExpression" | "FunctionExpression" } =>
    node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";

const mentions = (node: Node, name: string): boolean =>
    (node.type === "Identifier" && node.name === name) || children(node).some(child => mentions(child, name));

/** The plain names of a declaration's lookups, or null when `lookup` isn't an object literal of them. */
const lookupNames = (declaration: ObjectExpression): readonly string[] | null => {
    const lookup = declaration.properties.find(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "lookup");
    if (lookup === undefined) return [];
    if (lookup.type !== "Property" || lookup.value.type !== "ObjectExpression") return null;
    const names = lookup.value.properties.map(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" ? property.key.name : null);
    return names.every(name => name !== null) ? names.filter(name => name !== null) : null;
};

/** By lookup, the names in its `write`, where it's an array literal of identifiers. */
const lookupWrites = (declaration: ObjectExpression): ReadonlyMap<string, ReadonlySet<string>> => {
    const lookup = declaration.properties.find(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "lookup");
    const writes = new Map<string, ReadonlySet<string>>();
    if (lookup?.type !== "Property" || lookup.value.type !== "ObjectExpression") return writes;
    for (const property of lookup.value.properties) {
        if (property.type !== "Property" || property.computed || property.key.type !== "Identifier" || property.value.type !== "ObjectExpression") continue;
        const write = property.value.properties.find(field => field.type === "Property" && !field.computed && field.key.type === "Identifier" && field.key.name === "write");
        if (write?.type !== "Property" || write.value.type !== "ArrayExpression") continue;
        writes.set(property.key.name, new Set(write.value.elements.flatMap(element => element?.type === "Identifier" ? [element.name] : [])));
    }
    return writes;
};

/** The names of a declaration's lookups through an index: those declared as an object literal with `index`. */
const indexLookupNames = (declaration: ObjectExpression): ReadonlySet<string> => {
    const lookup = declaration.properties.find(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "lookup");
    if (lookup?.type !== "Property" || lookup.value.type !== "ObjectExpression") return new Set();
    return new Set(lookup.value.properties.flatMap(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.value.type === "ObjectExpression"
            && property.value.properties.some(field => field.type === "Property" && !field.computed && field.key.type === "Identifier" && field.key.name === "index")
            ? [property.key.name] : []));
};

type Group = "resources" | "lookup" | "reduce" | "up";

/** Whether a declaration's `components` says `whole: true`: its body uses its row whole, on purpose. */
const takesRowWhole = (declaration: ObjectExpression): boolean => declaration.properties.some(property =>
    property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "components"
    && property.value.type === "ObjectExpression" && property.value.properties.some(member =>
        member.type === "Property" && !member.computed && member.key.type === "Identifier" && member.key.name === "whole"
        && member.value.type === "Literal" && member.value.value === true));

const isGroup = (name: string): name is Group => name === "resources" || name === "lookup" || name === "reduce" || name === "up";

/**
 * What a body reads, writes and contributes to through its row and context, for the parts where every use shows in
 * its source. `row` and `context` are the indexes of those parameters, or -1 for none. The row and the
 * context's `resources`, `lookup` and `reduce` are indexed only by module-scope keys the body doesn't shadow, or
 * destructured by them, and never passed on, aliased or spread. A lookup's results are followed where each is indexed
 * by such keys or tested, directly or through a `const` declared once; a lookup through an index's lists where they're
 * read for `length` and `changed`, and their rows from `at` as a lookup's results are. A row whose declaration takes it
 * `whole` isn't followed.
 */
export const usedBy = (declaration: ObjectExpression, body: Node, module: ModuleScope, positions: { readonly row: number; readonly context: number }): Used => {
    const used = followedBy(declaration, body, module, positions);
    const changed = used.lookupChanged === undefined ? {} : { lookupChanged: used.lookupChanged };
    if (takesRowWhole(declaration)) return { query: null, resources: used.resources, lookups: used.lookups, up: used.up, commands: used.commands, ...changed };
    // A body without a row loses none.
    return positions.row < 0 && used.rowLost !== undefined ? { query: used.query, resources: used.resources, lookups: used.lookups, up: used.up, commands: used.commands, ...changed } : used;
};

const followedBy = (declaration: ObjectExpression, body: Node, module: ModuleScope, positions: { readonly row: number; readonly context: number }): Used => {
    if (!isFunctionBody(body)) return unknownAt(body, "its body isn't a function written in place");
    if (body.type === "FunctionExpression" && mentions(body.body, "arguments")) return unknownAt(body, "it reads `arguments`");
    // Code `eval` runs can use anything.
    if (mentions(body, "eval")) return unknownAt(body, "it calls `eval`");
    const counts = new Map<string, number>();
    const declaredAt = new Map<string, Node>();
    declaredIn(body.body, (name, at) => {
        counts.set(name, (counts.get(name) ?? 0) + 1);
        if (!declaredAt.has(name)) declaredAt.set(name, at);
    });
    const parameters = new Set(body.params.flatMap(parameter => patternNames(parameter)));
    const isKey = (name: string): boolean => module.has(name) && !counts.has(name) && !parameters.has(name);
    /** The key `node` names: a module-scope binding, or a namespace's member (`Shapes.circle`, `Model.Todo.done`), as its source; null for any other. */
    const keyOf = (node: Node): string | null => {
        if (node.type === "Identifier") return isKey(node.name) ? node.name : null;
        if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
        const object = node.object.type === "Identifier" ? (isKey(node.object.name) ? node.object.name : null) : keyOf(node.object);
        return object === null ? null : `${object}.${node.property.name}`;
    };
    const lookups = lookupNames(declaration);
    const indexed = indexLookupNames(declaration);
    const written = lookupWrites(declaration);
    let lookupChanged: { readonly at: Node; readonly key: string } | undefined;

    const query = { read: new Set<string>(), write: new Set<string>(), mutate: new Set<string>() };
    const resources = { read: new Set<string>(), write: new Set<string>(), mutate: new Set<string>(), reduce: new Set<string>() };
    const up = new Set<string>();
    let upKnown = true;
    const lookupReads = new Map<string, Set<string> | null>((lookups ?? []).map(name => [name, new Set<string>()]));
    let rowLost: { readonly at: Node; readonly why: string } | undefined;
    /** Stops following the row, at the first use it can't. */
    const loseRow = (at: Node, why: string): void => { rowLost ??= { at, why }; };
    let resourcesKnown = true;
    let lookupsKnown = lookups !== null;
    const commands = { spawn: new Set<string>(), add: new Set<string>(), remove: new Set<string>(), despawn: false };
    let commandsKnown = true;
    /** Names bound to the context's commands. */
    const commandNames = new Set<string>();
    const unknownLookup = (lookup: string): void => { lookupReads.set(lookup, null); };
    const unknownGroup = (group: Group): void => {
        if (group === "lookup") lookupsKnown = false;
        else if (group === "up") upKnown = false;
        else resourcesKnown = false;
    };

    /** Names bound to a context group, to a lookup function, or to a lookup's result. */
    const groups = new Map<string, Group>();
    const callers = new Map<string, string>();
    const results = new Map<string, string>();
    /** Names bound to a row an index lookup's list gave, by lookup. */
    const rows = new Map<string, string>();
    /** The initializers `collect` followed: the context or a group, destructured or bound to a name. */
    const followed = new Set<Node>();

    /** Reads `pattern`'s computed module-scope keys; false when it does anything else. Named properties go to `named`. */
    const destructure = (pattern: Pattern, named: (property: string, value: Pattern) => boolean, keyed: (key: string) => void): boolean => {
        if (pattern.type !== "ObjectPattern") return false;
        for (const property of pattern.properties) {
            if (property.type === "RestElement") return false;
            if (!property.computed) {
                if (property.key.type !== "Identifier" || !named(property.key.name, property.value)) return false;
                continue;
            }
            const key = keyOf(property.key);
            if (key === null) return false;
            keyed(key);
        }
        return true;
    };
    const rowNamed = (property: string): boolean => property === "entity";
    const lookupNamed = (property: string, value: Pattern): boolean => {
        if (lookups === null || !lookups.includes(property)) return false;
        if (value.type === "Identifier" && counts.get(value.name) === (parameters.has(value.name) ? undefined : 1)) callers.set(value.name, property);
        else unknownLookup(property);
        return true;
    };
    /** Destructures a group: lookups by name, resources by key as reads, and reductions not at all. */
    const destructureGroup = (group: Group, pattern: Pattern): void => {
        if (group === "lookup") {
            if (!destructure(pattern, lookupNamed, () => { lookupsKnown = false; })) lookupsKnown = false;
        }
        else if (group === "resources") {
            if (!destructure(pattern, () => false, key => resources.read.add(key))) resourcesKnown = false;
        }
        else if (group === "up") {
            if (!destructure(pattern, () => false, key => up.add(key))) upKnown = false;
        }
        else resourcesKnown = false;
    };
    /** Binds the context's groups from a destructuring of it; `declaredOnce` says whether a bound name is safe to follow. */
    const contextNamed = (declaredOnce: (name: string) => boolean) => (property: string, value: Pattern): boolean => {
        if (property === "commands") {
            if (value.type === "Identifier" && declaredOnce(value.name)) commandNames.add(value.name);
            else commandsKnown = false;
            return true;
        }
        if (!isGroup(property)) return true;
        if (value.type === "Identifier" && declaredOnce(value.name)) groups.set(value.name, property);
        else if (value.type === "ObjectPattern") destructureGroup(property, value);
        else unknownGroup(property);
        return true;
    };
    const unknownContext = (): void => {
        resourcesKnown = false;
        lookupsKnown = false;
        upKnown = false;
        commandsKnown = false;
    };

    const row = positions.row < 0 ? undefined : body.params[positions.row];
    const context = positions.context < 0 ? undefined : body.params[positions.context];
    const rowName = row?.type === "Identifier" && !counts.has(row.name) ? row.name : null;
    const contextName = context?.type === "Identifier" && !counts.has(context.name) ? context.name : null;
    if (row?.type === "Identifier" && rowName === null) loseRow(declaredAt.get(row.name) ?? row, `it declares another \`${row.name}\` here, which hides its row: rename one`);
    else if (row !== undefined && rowName === null && !destructure(row, rowNamed, key => query.read.add(key))) loseRow(row, "it destructures its row by something other than its keys and `entity`");
    if (context !== undefined && contextName === null && !destructure(context, contextNamed(name => !counts.has(name)), () => unknownContext())) unknownContext();

    /** A lookup's row `value`, a child of `ancestors[at]`: indexed by a key, read for `entity`, bound to a `const`, or tested. */
    const rowOf = (lookup: string, value: Node, ancestors: readonly Node[], at: number): void => {
        const parent = ancestors[at];
        if (parent?.type === "MemberExpression" && parent.object === value) {
            const key = parent.computed ? keyOf(parent.property) : null;
            if (key !== null) {
                lookupReads.get(lookup)?.add(key);
                if (written.get(lookup)?.has(key) === true && deepUseOf(parent, ancestors, at - 1)?.mutate === true) lookupChanged ??= { at: parent, key };
            }
            // A row's `changed` says whether what its lookup watches changed; an index's rows name their entity.
            else if (!(!parent.computed && parent.property.type === "Identifier"
                && (parent.property.name === "changed" || (indexed.has(lookup) && parent.property.name === "entity")))) unknownLookup(lookup);
        }
        else if (parent?.type === "VariableDeclarator" && parent.init === value && parent.id.type === "Identifier"
            && (results.get(parent.id.name) === lookup || rows.get(parent.id.name) === lookup)) return;
        else if (!isTested(value, parent)) unknownLookup(lookup);
    };
    /**
     * A lookup's result `value`, a child of `ancestors[at]`: a row as `rowOf` takes it, or an index lookup's list, read
     * for `length` and `changed`, its rows from `at` taken as rows.
     */
    const result = (lookup: string, value: Node, ancestors: readonly Node[], at: number): void => {
        const parent = ancestors[at];
        if (indexed.has(lookup) && parent?.type === "MemberExpression" && parent.object === value && !parent.computed && parent.property.type === "Identifier") {
            const { name } = parent.property;
            if (name === "length" || name === "changed") return;
            const call = ancestors[at - 1];
            if (name === "at" && call?.type === "CallExpression" && call.callee === parent) return rowOf(lookup, call, ancestors, at - 2);
        }
        rowOf(lookup, value, ancestors, at);
    };
    /** A reference to a lookup's function, `callee`, a child of `ancestors[at]`. */
    const called = (lookup: string, callee: Node, ancestors: readonly Node[], at: number): void => {
        const parent = ancestors[at];
        if (parent?.type === "CallExpression" && parent.callee === callee) result(lookup, parent, ancestors, at - 1);
        else unknownLookup(lookup);
    };

    /** The group `node` is: a name bound to one, or `context.group`. */
    const groupAt = (node: Node): Group | undefined => {
        if (node.type === "Identifier") return groups.get(node.name);
        if (node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier" && node.object.name === contextName
            && node.property.type === "Identifier" && isGroup(node.property.name)) return node.property.name;
        return undefined;
    };
    /** The lookup a call calls, when it's a lookup's function by name or through its group. */
    const calledLookup = (call: Node): string | undefined => {
        if (call.type !== "CallExpression") return undefined;
        const { callee } = call;
        if (callee.type === "Identifier") return callers.get(callee.name);
        if (callee.type === "MemberExpression" && !callee.computed && groupAt(callee.object) === "lookup"
            && callee.property.type === "Identifier" && lookups?.includes(callee.property.name)) return callee.property.name;
        return undefined;
    };
    /** The index lookup whose list's `at` a call calls: on a name bound to the list, or on the lookup's call itself. */
    const rowCall = (call: Node): string | undefined => {
        if (call.type !== "CallExpression" || call.callee.type !== "MemberExpression" || call.callee.computed
            || call.callee.property.type !== "Identifier" || call.callee.property.name !== "at") return undefined;
        const list = call.callee.object;
        const lookup = list.type === "Identifier" ? results.get(list.name) : calledLookup(list);
        return lookup !== undefined && indexed.has(lookup) ? lookup : undefined;
    };
    /** Whether `node` is `context.commands`. */
    const isContextCommands = (node: Node): boolean => node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier"
        && node.object.name === contextName && node.property.type === "Identifier" && node.property.name === "commands";
    /** The keys and lists of keys a command's argument names: a key or list by binding, or an array literal of them. */
    const listOf = (node: Node | undefined): readonly string[] | null => {
        if (node === undefined) return null;
        const key = keyOf(node);
        if (key !== null) return [key];
        if (node.type !== "ArrayExpression") return null;
        const names: string[] = [];
        for (const element of node.elements) {
            const named = element === null ? null : keyOf(element.type === "SpreadElement" ? element.argument : element);
            if (named === null) return null;
            names.push(named);
        }
        return names;
    };
    /** A use of the commands at `node`, a child of `ancestors[at]`: a call of one of them, whose keys are listed. */
    const useCommands = (node: Node, ancestors: readonly Node[], at: number): void => {
        const parent = ancestors[at];
        const call = ancestors[at - 1];
        if (parent?.type !== "MemberExpression" || parent.object !== node || parent.computed || parent.property.type !== "Identifier"
            || call?.type !== "CallExpression" || call.callee !== parent) {
            commandsKnown = false;
            return;
        }
        const command = parent.property.name;
        if (command === "despawn" || command === "despawnWhere") {
            commands.despawn = true;
            return;
        }
        const listed = command === "spawn" ? listOf(call.arguments[0]) : command === "add" || command === "remove" ? listOf(call.arguments[1]) : null;
        if (listed === null || (command !== "spawn" && command !== "add" && command !== "remove")) {
            commandsKnown = false;
            return;
        }
        for (const name of listed) commands[command].add(name);
    };
    /** Finds groups and lookups bound by `const` declarations declared once, and `const`s holding a lookup's result, before any reference is classified. */
    const collect = (node: Node, kind: string | undefined): void => {
        if (node.type === "VariableDeclarator" && kind === "const" && node.init) {
            const once = (name: string): boolean => counts.get(name) === 1;
            const group = groupAt(node.init);
            if (node.id.type === "Identifier" && once(node.id.name)) {
                const lookup = calledLookup(node.init);
                if (lookup !== undefined) results.set(node.id.name, lookup);
                const listed = rowCall(node.init);
                if (listed !== undefined) rows.set(node.id.name, listed);
                if (group !== undefined) {
                    groups.set(node.id.name, group);
                    followed.add(node.init);
                }
                if (isContextCommands(node.init)) {
                    commandNames.add(node.id.name);
                    followed.add(node.init);
                }
            }
            else if (node.init.type === "Identifier" && node.init.name === contextName) {
                if (destructure(node.id, contextNamed(once), () => unknownContext())) followed.add(node.init);
            }
            else if (group !== undefined) {
                destructureGroup(group, node.id);
                followed.add(node.init);
            }
        }
        for (const child of children(node)) collect(child, node.type === "VariableDeclaration" ? node.kind : kind);
    };
    collect(body.body, undefined);

    /** A use of group `group` at `node`, a child of `ancestors[at]`. */
    const useGroup = (group: Group, node: Node, ancestors: readonly Node[], at: number): void => {
        if (followed.has(node)) return;
        const parent = ancestors[at];
        const grandparent = ancestors[at - 1];
        // `up` is null for a row without a parent, so it's tested.
        if (group === "up" && isTested(node, parent)) return;
        if (parent?.type !== "MemberExpression" || parent.object !== node) return unknownGroup(group);
        const { property } = parent;
        if (group === "lookup") {
            if (!parent.computed && property.type === "Identifier" && lookups?.includes(property.name)) called(property.name, parent, ancestors, at - 1);
            else lookupsKnown = false;
            return;
        }
        const key = parent.computed ? keyOf(property) : null;
        if (key === null) return unknownGroup(group);
        if (group === "reduce") {
            if (grandparent?.type === "CallExpression" && grandparent.callee === parent) resources.reduce.add(key);
            else resourcesKnown = false;
            return;
        }
        if (group === "up") {
            const use = deepUseOf(parent, ancestors, at - 1);
            if (use === null || use.write || use.mutate) upKnown = false;
            else up.add(key);
            return;
        }
        const use = deepUseOf(parent, ancestors, at - 1);
        if (use === null) return unknownGroup(group);
        if (use.read) resources.read.add(key);
        if (use.write) resources.write.add(key);
        if (use.mutate) resources.mutate.add(key);
    };

    /** Classifies a reference; `ancestors` ends with its parent. */
    const reference = (node: Node & { readonly type: "Identifier" }, ancestors: readonly Node[]): void => {
        const { name } = node;
        const parent = ancestors.at(-1);
        const grandparent = ancestors.at(-2);
        if (name === rowName) {
            if (parent?.type === "MemberExpression" && parent.object === node) {
                const { property } = parent;
                if (!parent.computed) {
                    if (property.type !== "Identifier" || !rowNamed(property.name)) loseRow(parent, "it reads a member of its row by name, and a row names only `entity`");
                    return;
                }
                const key = keyOf(property);
                // A part of a value written, `row[key][0] = …`, writes it, which the compiler rejects as it must.
                const use = key === null ? null : deepUseOf(parent, ancestors, ancestors.length - 2);
                if (key === null) loseRow(parent, "it indexes its row by something other than a module-scope key");
                else if (use === null) loseRow(parent, "it deletes a member of its row");
                else {
                    if (use.read) query.read.add(key);
                    if (use.write) query.write.add(key);
                    if (use.mutate) query.mutate.add(key);
                }
            }
            else if (!(parent?.type === "VariableDeclarator" && parent.init === node && destructure(parent.id, rowNamed, key => query.read.add(key)))) {
                loseRow(parent ?? node, "it passes its row on, aliases or spreads it");
            }
        }
        else if (name === contextName) {
            if (parent?.type === "MemberExpression" && parent.object === node && !parent.computed && parent.property.type === "Identifier") {
                const property = parent.property.name;
                if (isGroup(property)) useGroup(property, parent, ancestors, ancestors.length - 2);
                else if (property === "commands" && !followed.has(parent)) useCommands(parent, ancestors, ancestors.length - 2);
                return;
            }
            if (!followed.has(node)) unknownContext();
        }
        else {
            const at = ancestors.length - 1;
            if (commandNames.has(name)) return useCommands(node, ancestors, at);
            const group = groups.get(name);
            if (group !== undefined) return useGroup(group, node, ancestors, at);
            const caller = callers.get(name);
            if (caller !== undefined) return called(caller, node, ancestors, at);
            const lookup = results.get(name);
            if (lookup !== undefined) return result(lookup, node, ancestors, at);
            const row = rows.get(name);
            if (row !== undefined) rowOf(row, node, ancestors, at);
        }
    };

    const ancestors: Node[] = [];
    const visit = (node: Node): void => {
        if (node.type === "Identifier" && !isName(node, ancestors.at(-1))) reference(node, ancestors);
        ancestors.push(node);
        if (node.type === "VariableDeclarator") {
            visitPattern(node.id);
            if (node.init !== null && node.init !== undefined) visit(node.init);
        }
        else for (const child of children(node)) visit(child);
        ancestors.pop();
    };
    /** A pattern that binds names: its names aren't references, but its defaults and computed keys hold them. */
    const visitPattern = (pattern: Node): void => {
        ancestors.push(pattern);
        if (pattern.type === "ObjectPattern") {
            for (const property of pattern.properties) {
                ancestors.push(property);
                if (property.type === "RestElement") visitPattern(property.argument);
                else {
                    if (property.computed) visit(property.key);
                    visitPattern(property.value);
                }
                ancestors.pop();
            }
        }
        else if (pattern.type === "ArrayPattern") for (const element of pattern.elements) { if (element !== null) visitPattern(element); }
        else if (pattern.type === "RestElement") visitPattern(pattern.argument);
        else if (pattern.type === "AssignmentPattern") {
            visitPattern(pattern.left);
            visit(pattern.right);
        }
        ancestors.pop();
    };
    for (const parameter of body.params) visitPattern(parameter);
    visit(body.body);
    return {
        query: rowLost === undefined ? query : null,
        ...rowLost === undefined ? {} : { rowLost },
        resources: resourcesKnown ? resources : null,
        lookups: lookupsKnown ? lookupReads : null,
        up: upKnown ? up : null,
        commands: commandsKnown ? commands : null,
        ...lookupChanged === undefined ? {} : { lookupChanged },
    };
};

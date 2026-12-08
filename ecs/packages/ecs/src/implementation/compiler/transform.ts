// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Expression, FunctionDeclaration, MaybeNamedFunctionDeclaration, Node, ObjectExpression, Program, SimpleCallExpression } from 'estree';
import { compileKernel, type CompiledKernel } from './compile-kernel.js';
import { createLists, type KeyImport, type ListNames, type Named } from './lists.js';
import { followQuery } from './queries.js';
import { children, declaredIn, isFunction } from './estree.js';
import { fail, failureOf, type Failure } from './failure.js';
import { isPending, type Link, type Linker } from './link.js';
import { createModule, locateIn, type Module, type ModuleBinding } from './module-scope.js';
import type { PackageCopies, PackageCopy } from './package-copies.js';
import { archetypeFunction } from './archetypes.js';
import { despawnSites, listSites, spawnSites } from './spawns.js';
import { kernelOf, type KernelRequest } from './signature.js';
import { usedBy, type Used } from './body-access.js';
import { checkPredicate, predicatesOf } from './predicates.js';
import { accessText, followsAll, inOrder, resolvedDeclaration, unrequired, type QueryKeys } from './inferred.js';
import { neverReachesCommands } from './terminal.js';
import { basename, dirname, relative } from './posix.js';
import { lookupSites } from './lookups.js';
import { terminalBodiesName } from '../world/terminal.js';
import { accessName as accessName$ } from '../../interface/registry/ids.js';

export type Parse = (code: string) => Program;
/**
 * The copy of the package an import specifier, resolved from the module being transformed, is a module of that exports
 * `namespace`; null when it's no such module. Compiled code imports the runtime from that copy.
 */
export type ResolveSystemImport = (source: string, namespace: "System") => Promise<PackageCopy | null>;
/**
 * The JS expression for kernel `index`'s module url. `identity` is everything the description and module are
 * compiled to (the description without its url, plus the module source), so it can version the url.
 */
export type KernelUrl = (index: number, identity: string) => string;
/**
 * `kernels[i]` is the source of kernel `i`'s module, which exports `create`. `dependencies` are the other files
 * whose functions and constants the kernels inline, or that compiling them read before failing.
 */
export type TransformResult =
    | { readonly code: string; readonly kernels: readonly string[]; readonly dependencies: readonly string[]; readonly warnings: readonly string[] }
    | { readonly failure: Failure; readonly dependencies: readonly string[] };

type Edit = { readonly start: number; readonly end: number; readonly text: string };

/** The module's local names of the package's `System`, and the copy of the package the first of them comes from. */
const systemLocals = async (program: Program, resolveSystemImport: ResolveSystemImport): Promise<{ readonly locals: ReadonlyMap<string, "System">; readonly copy: PackageCopy | null }> => {
    const locals = new Map<string, "System">();
    let copy: PackageCopy | null = null;
    for (const statement of program.body) {
        if (statement.type !== "ImportDeclaration" || typeof statement.source.value !== "string") continue;
        const specifiers = statement.specifiers.flatMap(specifier => specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier"
            && specifier.imported.name === "System" ? [specifier.local.name] : []);
        for (const local of specifiers) {
            const resolved = await resolveSystemImport(statement.source.value, "System");
            if (resolved === null) continue;
            copy ??= resolved;
            locals.set(local, "System");
        }
    }
    return { locals, copy };
};

/** What made a body: `System.create`, `System.render`, `System.exited`, `System.entered` (sync systems internally) or `System.changes`. */
export type Created = "system" | "render" | "exited" | "entered" | "changes";

const createdByMethod: { readonly [method: string]: Created } = { create: "system", render: "render", exited: "exited", entered: "entered", changes: "changes" };

/** `System.create`, `System.render`, `System.exited`, `System.entered` or `System.changes`, whose bodies the build reads; null for any other call. */
export const createdBy = (node: SimpleCallExpression, locals: ReadonlyMap<string, "System">): Created | null => {
    if (node.callee.type !== "MemberExpression" || node.callee.computed || node.callee.object.type !== "Identifier" || node.callee.property.type !== "Identifier") return null;
    if (locals.get(node.callee.object.name) !== "System") return null;
    return Object.hasOwn(createdByMethod, node.callee.property.name) ? createdByMethod[node.callee.property.name] : null;
};

/**
 * Which parameters are the row and the context: a system without `components` takes only its context, an exited or entered
 * system its row first, a render system its GPU context first, and a changes system its changes first.
 */
export const positionsOf = (created: Created, declaration: ObjectExpression): { readonly row: number; readonly context: number } => {
    if (created === "changes" || created === "render") return { row: -1, context: 1 };
    if (created === "exited" || created === "entered") return { row: 0, context: 1 };
    const rowed = declaration.properties.some(property =>
        property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "components");
    return rowed ? { row: 0, context: 1 } : { row: -1, context: 0 };
};

/**
 * A spawn site's function: the components, then one parameter per value, so values pass without an object to a
 * spawner generated for the site's key order and the list's shape (`PreparedSpawn` in `world/prepared-spawn.ts`).
 * The keys are read in module scope, as the prepared spawn's argument, so no binding the function declares can capture
 * one (`hygiene.test.ts`).
 */
const spawnFunction = (name: string, prepare: string, keys: readonly string[]): string => {
    const values = keys.map((_, k) => `v${k}`).join(", ");
    return [
        `const ${name} = (p => (c, l${keys.length > 0 ? `, ${values}` : ""}) => {`,
        "const s = p.begin(c, l);",
        `return s === null ? p.fallback(c, l, [${values}]) : s(${values});`,
        `})(${prepare}(() => [${keys.join(", ")}]));`,
    ].join("\n");
};

/**
 * An add site's function: the entity, the components, then one parameter per value, each appended straight to the
 * commands' buffer (`PreparedAdd` in `world/prepared-spawn.ts`). Its keys are read in module scope, as a spawn site's are.
 */
const addFunction = (name: string, prepare: string, keys: readonly string[]): string => {
    const values = keys.map((_, k) => `v${k}`);
    return [
        `const ${name} = (p => (c, e, l${values.map(value => `, ${value}`).join("")}) => {`,
        `if (p.begin(c, e, l)) { ${values.map((value, k) => `p.value(${k}, ${value}); `).join("")}p.end(); }`,
        `else p.fallback(c, e, l, [${values.join(", ")}]);`,
        `})(${prepare}(() => [${keys.join(", ")}]));`,
    ].join("\n");
};

/**
 * A declaration written in place: an object literal, or one passed to a call that wraps it, as a helper giving it a
 * label or an id does; undefined for anything else.
 */
export const literalOf = (node: Node | undefined): ObjectExpression | undefined => {
    if (node?.type === "ObjectExpression") return node;
    if (node?.type === "CallExpression" && node.arguments[0]?.type === "ObjectExpression") return node.arguments[0];
    return undefined;
};

/** Fails the build for a key the body uses that its declaration doesn't require, which would otherwise narrow what it matches unseen. */
const requireRequired = (used: Used, declaration: ObjectExpression, body: Node, queries: QueryKeys): void => {
    const found = unrequired(used, declaration, queries);
    if (found !== null) fail(body, `${found.key} isn't in ${found.list}, so the system doesn't require it: add it there to use it`);
};

/** A function declaration with a name, which `export default` may leave out. */
const isNamed = (node: FunctionDeclaration | MaybeNamedFunctionDeclaration): node is FunctionDeclaration => node.id !== null;

/** The function a module-scope binding holds: a function declaration, or a `const` initialized by one. */
export const functionOf = (binding: ModuleBinding | undefined): Node | undefined => {
    if (binding?.kind === "function") return isNamed(binding.node) ? binding.node : undefined;
    if (binding?.kind === "const" && isFunction(binding.init)) return binding.init;
    return undefined;
};

/** The declaration of a system that declares nothing, made from its body alone. */
const empty: ObjectExpression = { type: "ObjectExpression", properties: [], start: 0, end: 0 };

/** Whether a declaration has property `name`, written out. */
/** Whether a declaration gives `name` the literal `true`, as the world takes `readonly`. */
const declaresTrue = (declaration: ObjectExpression, name: string): boolean => declaration.properties.some(property =>
    property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === name
    && property.value.type === "Literal" && property.value.value === true);

/** How the module at `importer` imports the file `file`: by its path relative to the importer's. */
const specifierOf = (importer: string, file: string): string => {
    const path = relative(dirname(importer), file);
    return path.startsWith("../") ? path : `./${path}`;
};

const uniqueName = (code: string, base: string): string => {
    let name = base;
    for (let n = 1; code.includes(name); n++) name = `${base}${n}`;
    return name;
};

/** Compiles a kernel, loading what it imports as compiling reaches it. */
const compileLinked = async (declaration: ObjectExpression, body: Node, module: Module, request: KernelRequest, link: Link | null, packages: PackageCopies | null): Promise<CompiledKernel> => {
    for (;;) {
        try {
            return compileKernel(declaration, body, module, request.target, link, !request.required, packages);
        } catch (error) {
            if (!isPending(error)) throw error;
            await error.pending;
        }
    }
};

/**
 * What describing a module's systems reads of its transform (`describe.ts`), made only when asked: the module as
 * transformed, its names of `System`, each kernel it compiled and each body it tried that left the
 * subset, by the call, and a compile of any system's body as a kernel required for `target`.
 */
export type TransformedSites = {
    readonly program: Program;
    readonly module: Module;
    readonly locals: ReadonlyMap<string, "System">;
    readonly link: Link | null;
    readonly kernels: ReadonlyMap<Node, { readonly kernel: CompiledKernel; readonly required: boolean }>;
    readonly tried: ReadonlyMap<Node, Failure>;
    readonly compile: (declaration: ObjectExpression, body: Node, target: "cpu" | "gpu") => Promise<CompiledKernel | Failure>;
};

type KernelSite = { readonly node: SimpleCallExpression; readonly declaration: ObjectExpression; readonly body: Node; readonly request: KernelRequest; readonly used: Used };

/**
 * The module's `System.create` calls that compile to kernels, required or, when `automatic`, tried: at module scope,
 * with an inline body. Throws for a required one elsewhere or without one; a tried one there runs as written.
 */
const kernelSites = (program: Program, locals: ReadonlyMap<string, "System">, automatic: boolean, module: Module, queries: QueryKeys): readonly KernelSite[] => {
    const sites: KernelSite[] = [];
    const visit = (node: Node, nested: boolean): void => {
        if (node.type === "CallExpression" && createdBy(node, locals) === "system") {
            const [declaration, body] = node.arguments;
            // One argument makes a composite, or a system from its body alone: never a kernel.
            const request = declaration?.type === "ObjectExpression" && body !== undefined ? kernelOf(declaration) : null;
            if (declaration?.type === "ObjectExpression" && request !== null) {
                const inline = body !== undefined && isFunction(body);
                if (request.required && nested) fail(node, "kernel systems must be declared at module scope");
                if (request.required && !inline) fail(node, "a kernel needs an inline body");
                if (!nested && inline && (request.required || automatic)) {
                    const used = inOrder(usedBy(declaration, body, module.bindings, positionsOf("system", declaration)), declaration, queries);
                    requireRequired(used, declaration, body, queries);
                    // A kernel compiles from what its body uses, so the build must see every use.
                    if (followsAll(used, declaration)) sites.push({ node, declaration, body, request, used });
                    else if (request.required) fail(body, "a kernel's body indexes its row and context by key directly, or destructures them by key, so the build sees what it reads and writes; it can't pass them on, alias or spread them");
                }
            }
        }
        const inner = nested || isFunction(node);
        for (const child of children(node)) visit(child, inner);
    };
    visit(program, false);
    return sites;
};

/**
 * Wraps each kernel `System.create(declaration, body)` call as `attachKernel(call, description)`, and returns each
 * kernel's `create` as its own module, referenced by `description.url`. Functions and constants kernels import are
 * inlined through `linker`.
 * Also passes the values of main-thread spawns and adds of literal keys positionally (`spawns.ts`).
 * Returns null when the module has neither, and a `Failure` when a kernel leaves the subset.
 */
export const transformKernels = async (
    code: string, id: string, parse: Parse, resolveSystemImport: ResolveSystemImport, kernelUrl: KernelUrl, linker?: Linker,
    /** Whether unflagged systems are tried as kernels; tests turn it off to run their bodies as written. */
    automatic = true,
    /** How messages name the module: its path in its package; the file's name without one. */
    label?: string,
    /** The copies of the package modules are in, the linker's by default: which modules are its interface. */
    packages: PackageCopies | null = linker?.packages ?? null,
    /** Reads what describing the module's systems needs, after its kernels compiled; the plugin never passes it. */
    describe?: (sites: TransformedSites) => Promise<void>,
): Promise<TransformResult | null> => {
    if (!code.includes("System") || id.includes("\0")) return null;
    const program = parse(code);
    const { locals, copy } = await systemLocals(program, resolveSystemImport);
    if (copy === null) return null;
    const file = id.split("?")[0] ?? id;
    const module = createModule(file, program, locateIn(code));
    linker?.add(module);
    const dependencies = new Set<string>();
    const at = (node: Node): string => {
        const { line, column } = module.locate(node.start);
        return `${label ?? basename(file)}:${line}:${column}`;
    };
    const warnings: string[] = [];
    const accessName = uniqueName(code, "access$");
    let accessing = false;
    const link: Link | null = linker === undefined ? null : {
        module: dependency => {
            if (dependency !== file) dependencies.add(dependency);
            return linker.module(dependency);
        },
        resolve: linker.resolve,
        reductionOf: linker.reductionOf,
        sharedOf: linker.sharedOf,
        packages: linker.packages,
    };
    const attach = uniqueName(code, "attachKernel$");
    const prepare = uniqueName(code, "prepareSpawn$");
    const prepareAddName = uniqueName(code, "prepareAdd$");
    const spawnName = uniqueName(code, "spawn$");
    const terminal = uniqueName(code, "terminal$");
    const prepareLookupName = uniqueName(code, "prepareLookup$");
    const lookupName = uniqueName(code, "lookup$");
    const listName = uniqueName(code, "list$");
    const archetypeName = uniqueName(code, "archetype$");
    let indexing = false;
    let looking = false;
    let terminals = false;
    const edits: Edit[] = [];
    const kernels: string[] = [];
    /** Each compiled kernel's description, by its call, and whether its declaration required it. */
    const compiled = new Map<Node, { readonly description: string; readonly required: boolean; readonly used: Used }>();
    /** Module-scope declarations of prepared spawns, appended after everything they name is declared. */
    const prepared: string[] = [];
    let adding = false;
    let spawning = false;
    /** The names `outermost`, the outermost function around a node, declares anywhere: any may shadow a module's key there. */
    const shadowedBy = (outermost: Node | null): ReadonlySet<string> => {
        const names = new Set<string>();
        if (outermost !== null) declaredIn(outermost, name => names.add(name));
        return names;
    };
    /** What each query a declaration names requires, by its node (`readQueries`). */
    let queries: ReadonlyMap<Node, readonly string[] | null> = new Map();
    const queryKeys: QueryKeys = node => queries.get(node) ?? null;
    /** By each `System.create` call whose `filter` has predicates: the resources they read, null where the build can't follow them. */
    const whereReads = new Map<Node, ReadonlySet<string> | null>();
    const visit = (node: Node, nested: boolean, outermost: Node | null = null): void => {
        const created = node.type === "CallExpression" ? createdBy(node, locals) : null;
        const [first, second] = node.type === "CallExpression" ? node.arguments : [];
        /** Whether `node` is a function, written in place or bound by name at module scope. */
        const functional = (node: Node | undefined): boolean => node !== undefined && (isFunction(node) || (node.type === "Identifier" && functionOf(module.bindings.get(node.name)) !== undefined));
        // One argument that isn't a body makes a composite, of a list or a declaration: never a kernel, nor checked.
        const composite = created === "system" && first !== undefined && second === undefined && !functional(first);
        if (node.type === "CallExpression" && created !== null && !composite) {
            // A system that declares nothing is made from its body alone, which takes only its context.
            const alone = created === "system" && first !== undefined && functional(first) && second === undefined;
            const declaration = alone ? undefined : literalOf(first);
            const given = alone ? first : second;
            // A body given by name is the function its module binds it to, which the build reads in its place.
            const body = given?.type === "Identifier" ? functionOf(module.bindings.get(given.name)) ?? given : given;
            const kernel = compiled.get(node);
            const positions = alone ? { row: -1, context: 0 } : declaration?.type === "ObjectExpression" ? positionsOf(created, declaration) : created === "render" ? positionsOf(created, empty) : null;
            // A declaration not written in place, or a body that isn't a function written in place, is one the build can't
            // read: it takes what it uses from an internal factory, or fails where it's made.
            if (positions === null || first === undefined || first.type === "SpreadElement" || body === undefined || body.type === "SpreadElement" || !isFunction(body)) {
                for (const child of children(node)) visit(child, nested || isFunction(node), outermost ?? (isFunction(node) ? node : null));
                return;
            }
            // A row is bound to each entity in turn, so a body resuming later would read and write another's.
            if ((body.type === "ArrowFunctionExpression" || body.type === "FunctionExpression" || body.type === "FunctionDeclaration") && (body.async || body.generator)) {
                fail(body, `a body can't be ${body.async ? "async" : "a generator"}: its row and context are rebound for the next entity while it waits, so start the work and finish it in a later run`);
            }
            const declared = declaration?.type === "ObjectExpression" ? declaration : empty;
            const used = kernel?.used ?? inOrder(usedBy(declared, body, module.bindings, positions), declared, queryKeys);
            requireRequired(used, declared, body, queryKeys);
            const where = at(body);
            // A readonly system's row, a sync system's, and a lookup's rows it can't follow are taken as read whole, which is
            // what their declarations already say; a system's row taken as written whole would change its schedule unseen.
            if (created === "system" && used.rowLost !== undefined && !declaresTrue(declared, "readonly")) {
                fail(used.rowLost.at, `the build can't follow how this body uses its row, since ${used.rowLost.why}, so it would take every component in with, added and changed as written: index the row by key directly, or destructure it by key; or declare \`components: { whole: true }\` for a body that uses its row whole`);
            }
            if (used.lookupChanged !== undefined) {
                fail(used.lookupChanged.at, `this changes something inside ${used.lookupChanged.key}, which a lookup writes only whole: assign it a new value instead`);
            }
            accessing = true;
            const access = accessText(used, where, whereReads.has(node) ? whereReads.get(node) ?? null : undefined);
            if (kernel !== undefined) {
                // `first` is the declaration: a kernel's call has one written in place.
                const call = `${code.slice(node.start, first.start)}${accessName}(${code.slice(first.start, first.end)}, ${access})${code.slice(first.end, node.end)}`;
                edits.push({ start: node.start, end: node.end, text: `${attach}(${call}, ${kernel.description}${kernel.required ? "" : ", true"})` });
                return;
            }
            // Edits within a body apply only to one written in place; a body given by name is only read.
            if (given !== body) {
                edits.push({ start: first.start, end: first.start, text: `${accessName}(` }, { start: first.end, end: first.end, text: `, ${access})` });
                return;
            }
            // A system whose body never reaches its commands is terminal where its declaration allows (`world/tails.ts`).
            const terminalBody = created === "system" && neverReachesCommands(body, positions.context);
            if (terminalBody) terminals = true;
            if (alone) {
                // The body is the system's first argument, which takes what it uses, outside its terminal mark.
                edits.push(
                    { start: body.start, end: body.start, text: `${accessName}(${terminalBody ? `${terminal}(` : ""}` },
                    { start: body.end, end: body.end, text: `${terminalBody ? ")" : ""}, ${access})` },
                );
            }
            else {
                edits.push({ start: first.start, end: first.start, text: `${accessName}(` }, { start: first.end, end: first.end, text: `, ${access})` });
                if (terminalBody) edits.push({ start: body.start, end: body.start, text: `${terminal}(` }, { start: body.end, end: body.end, text: ")" });
            }
            // Names declared around the body may shadow a module's keys, so only the module's own are hoisted.
            const shadowed = shadowedBy(outermost);
            const spawns = spawnSites(body, module.bindings, positions.context, shadowed);
            // Index lookups pass their key positionally, through a list of their own (`world/prepared-lookup.ts`).
            const lookups = declaration?.type !== "ObjectExpression" ? [] : lookupSites(body, declaration, positions.context);
            const spawned = spawns?.sites ?? [];
            // Lists of keys its commands take are made once, with an index, rather than on every call.
            const made = new Map<number, { readonly end: number; readonly text: string }>();
            const listed = listSites(body, module.bindings, positions.context, shadowed);
            for (const site of listed) {
                const inside = [...spawned, ...lookups].some(other => other.start <= site.start && site.end <= other.end && !("components" in other && other.components.start === site.start));
                if (inside) continue;
                const name = `${listName}${prepared.length}`;
                prepared.push(`var ${name};`);
                indexing = true;
                made.set(site.start, { end: site.end, text: `(${name} ??= ${archetypeName}([${site.names.join(", ")}]))` });
            }
            // Literal declarations its commands despawn by are made once too, so each is read once.
            for (const site of despawnSites(body, module.bindings, positions.context, shadowed)) {
                const name = `${listName}${prepared.length}`;
                prepared.push(`var ${name};`);
                made.set(site.start, { end: site.end, text: `(${name} ??= ${code.slice(site.start, site.end)})` });
            }
            for (const site of lookups) {
                if (spawned.some(other => other.start < site.end && site.start < other.end)) continue;
                const name = `${lookupName}${prepared.length}`;
                prepared.push(`const ${name} = ${prepareLookupName}(${JSON.stringify(site.shape)}).find;`);
                looking = true;
                const values = [site.callee, ...site.values].map(value => code.slice(value.start, value.end));
                edits.push({ start: site.start, end: site.end, text: `${name}(${values.join(", ")})` });
            }
            if (spawns !== null && spawns.sites.length > 0) {
                for (const site of spawns.sites) {
                    const name = `${spawnName}${prepared.length}`;
                    prepared.push(site.kind === "spawn" ? spawnFunction(name, prepare, site.keys) : addFunction(name, prepareAddName, site.keys));
                    if (site.kind === "add") adding = true;
                    else spawning = true;
                    const values = [...site.entity === null ? [] : [site.entity], site.components, ...site.values].map(value => {
                        const list = made.get(value.start);
                        if (list === undefined || list.end !== value.end) return code.slice(value.start, value.end);
                        made.delete(value.start);
                        return list.text;
                    });
                    edits.push({ start: site.start, end: site.end, text: `${name}(${[spawns.commands, ...values].join(", ")})` });
                }
                for (const [start, { end, text }] of made) edits.push({ start, end, text });
                return;
            }
            for (const [start, { end, text }] of made) edits.push({ start, end, text });
        }
        const inner = nested || isFunction(node);
        for (const child of children(node)) visit(child, inner, outermost ?? (isFunction(node) ? node : null));
    };
    /** For describing: each kernel compiled and each tried body's failure, by its call. */
    const compiledKernels = new Map<Node, { readonly kernel: CompiledKernel; readonly required: boolean }>();
    const tried = new Map<Node, Failure>();
    /** The keys kernels name that the module doesn't bind, which it imports, by local name. */
    const keyImports = new Map<string, KeyImport>();
    try {
        await checkPredicates(program, module, locals, link, whereReads);
        queries = await readQueries(program, module, locals, link);
        for (const { node, declaration, body, request, used } of kernelSites(program, locals, automatic, module, queryKeys)) {
            let kernel: CompiledKernel;
            try {
                kernel = await compileLinked(resolvedDeclaration(declaration, used), body, module, request, link, packages);
            } catch (error) {
                // A body tried unflagged that leaves the subset runs as written.
                const failure = failureOf(error);
                if (!request.required && failure !== undefined) {
                    if (describe !== undefined) tried.set(node, failure);
                    continue;
                }
                throw error;
            }
            for (const item of kernel.imports) keyImports.set(item.local, item);
            const source = `export const create = ${kernel.create};\n`;
            compiled.set(node, { description: kernel.description(kernelUrl(kernels.length, `${kernel.description("")}\n${source}`)), required: request.required, used });
            if (describe !== undefined) compiledKernels.set(node, { kernel, required: request.required });
            kernels.push(source);
        }
        visit(program, false);
        if (describe !== undefined) {
            await describe({
                program, module, locals, link, kernels: compiledKernels, tried,
                compile: async (declaration, body, target) => {
                    try {
                        const used = inOrder(usedBy(declaration, body, module.bindings, positionsOf("system", declaration)), declaration, queryKeys);
                        if (!followsAll(used, declaration)) return fail(body, "a kernel's body indexes its row and context by key directly, or destructures them by key, so the build sees what it reads and writes; it can't pass them on, alias or spread them");
                        return await compileLinked(resolvedDeclaration(declaration, used), body, module, { target, required: true }, link, packages);
                    } catch (error) {
                        const failure = failureOf(error);
                        if (failure === undefined) throw error;
                        return failure;
                    }
                },
            });
        }
    } catch (error) {
        const failure = failureOf(error);
        if (failure === undefined) throw error;
        return { failure, dependencies: [...dependencies] };
    }
    if (edits.length === 0) return null;
    let result = code;
    for (const edit of [...edits].sort((a, b) => b.start - a.start)) result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    const imports = [
        ...kernels.length > 0 ? [`import { attachKernel as ${attach} } from ${JSON.stringify(copy.attachKernel)};`] : [],
        ...spawning ? [`import { prepareSpawn as ${prepare} } from ${JSON.stringify(copy.preparedSpawn)};`] : [],
        ...adding ? [`import { prepareAdd as ${prepareAddName} } from ${JSON.stringify(copy.preparedSpawn)};`] : [],
        ...[...keyImports.values()].map(item => `import { ${item.imported} as ${item.local} } from ${JSON.stringify(specifierOf(file, item.file))};`),
        ...looking ? [`import { prepareLookup as ${prepareLookupName} } from ${JSON.stringify(copy.preparedLookup)};`] : [],
    ];
    const marking = terminals ? [`function ${terminal}(body) { const set = Symbol.for(${JSON.stringify(terminalBodiesName)}); (globalThis[set] || (globalThis[set] = new WeakSet())).add(body); return body; }`] : [];
    // An internal factory may have given its declaration what its body uses first, which stands.
    const giving = accessing ? [`function ${accessName}(made, uses) { const key = Symbol.for(${JSON.stringify(accessName$)}); const map = globalThis[key] || (globalThis[key] = new WeakMap()); if (!map.has(made)) map.set(made, uses); return made; }`] : [];
    const indexed = indexing ? [archetypeFunction(archetypeName)] : [];
    return { code: [...imports, result, ...prepared, ...marking, ...giving, ...indexed].join("\n"), kernels, dependencies: [...dependencies], warnings };
};

/** The specifiers a module imports the package's `System` from: the package's own, whose values are fixed. */
const packageSpecifiersOf = (program: Program, locals: ReadonlyMap<string, "System">): ReadonlySet<string> => new Set(program.body.flatMap(statement =>
    statement.type === "ImportDeclaration" && typeof statement.source.value === "string" && statement.specifiers.some(specifier => locals.has(specifier.local.name)) ? [statement.source.value] : []));

/**
 * The declarations in a constructor's declaration that say which entities something matches, by `with`, `not` and
 * `where` and the queries they spread: an exited, entered or render system's own, its row's `components`, and each
 * lookup by entity's.
 */
const querySitesOf = (created: Created, declaration: ObjectExpression): readonly Expression[] => {
    const named = (node: ObjectExpression | Expression | undefined, name: string): Expression | undefined => {
        if (node?.type !== "ObjectExpression") return undefined;
        for (const property of node.properties) {
            if (property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === name && isExpression(property.value)) return property.value;
        }
        return undefined;
    };
    const found: Expression[] = [];
    if (created === "exited" || created === "entered" || created === "render") found.push(declaration);
    const row = named(declaration, "components");
    if (row !== undefined) found.push(row);
    const lookups = named(declaration, "lookup");
    if (lookups?.type === "ObjectExpression") {
        for (const property of lookups.properties) {
            if (property.type !== "Property" || property.computed || property.key.type !== "Identifier" || !isExpression(property.value)) continue;
            if (named(property.value, "index") === undefined) found.push(property.value);
        }
    }
    return found;
};

const isExpression = (node: Node): node is Expression => node.type !== "ObjectPattern" && node.type !== "ArrayPattern" && node.type !== "RestElement" && node.type !== "AssignmentPattern";

/** The names of an array literal's keys as written, bindings or namespaces' members; null where one is neither. */
const writtenNames = (node: Node): readonly string[] | null => {
    if (node.type !== "ArrayExpression") return null;
    const names: string[] = [];
    for (const element of node.elements) {
        const name = element === null ? null : writtenName(element);
        if (name === null) return null;
        names.push(name);
    }
    return names;
};

/** A key as written: an identifier, or a member chain of them, `Model.Todo.done`. */
const writtenName = (node: Node): string | null => {
    if (node.type === "Identifier") return node.name;
    if (node.type !== "MemberExpression" || node.computed || node.property.type !== "Identifier") return null;
    const object = writtenName(node.object);
    return object === null ? null : `${object}.${node.property.name}`;
};

/**
 * Reads what each declaration a constructor is called with in place matches, its row's, its lookups' and an exited,
 * entered or render system's own, through the queries it spreads and the constants and imports holding them
 * (`queries.ts`). Records what each requires as the body names those keys, or null where it can't name them, by the
 * declaration's node.
 * Loads what they import as reading reaches it.
 */
const readQueries = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null): Promise<ReadonlyMap<Node, readonly string[] | null>> => {
    const required = new Map<Node, readonly string[] | null>();
    const sites: { readonly created: Created; readonly declaration: ObjectExpression; readonly body: Node | undefined }[] = [];
    const collect = (node: Node): void => {
        const created = node.type === "CallExpression" ? createdBy(node, locals) : null;
        if (node.type === "CallExpression" && created !== null) {
            const declaration = literalOf(node.arguments[0]);
            const body = node.arguments[1];
            if (declaration !== undefined) sites.push({ created, declaration, body: body?.type === "SpreadElement" ? undefined : body });
        }
        for (const child of children(node)) collect(child);
    };
    collect(program);
    for (const { created, declaration, body } of sites) {
        for (const node of querySitesOf(created, declaration)) {
            for (;;) {
                try {
                    const followed = followQuery(node, module, link);
                    if ("error" in followed || !("parts" in followed)) {
                        required.set(node, null);
                        break;
                    }
                    const lists = createLists(module, link, body === undefined ? [declaration] : [declaration, body]);
                    let names: string[] | null = [];
                    for (const part of followed.parts) {
                        if (part.kind === "not") continue;
                        const named = part.kind === "where"
                            ? part.module === module ? writtenName(part.node) : keyName(lists.component(part.node, part.module))
                            : (part.module === module ? writtenNames(part.node) : null) ?? listNames(lists.names(part.node, part.module));
                        if (named === null) {
                            names = null;
                            break;
                        }
                        if (typeof named === "string") names.push(named);
                        else names.push(...named);
                    }
                    required.set(node, names);
                    break;
                } catch (error) {
                    if (!isPending(error)) throw error;
                    await error.pending;
                }
            }
        }
    }
    return required;
};

const keyName = (named: Named): string | null => named.kind === "key" ? named.name : null;
const listNames = (names: ListNames): readonly string[] | null => "error" in names ? null : names;

/**
 * Checks each `System.create` call's `filter` predicates read only their value, resources, literals and module-scope
 * constants and pure functions, failing the build otherwise, and records the resources they read by the call, as the
 * build infers a body's. Loads what they import as checking reaches it.
 */
const checkPredicates = async (program: Program, module: Module, locals: ReadonlyMap<string, "System">, link: Link | null, reads: Map<Node, ReadonlySet<string> | null>): Promise<void> => {
    const specifiers = packageSpecifiersOf(program, locals);
    const sites: { readonly call: Node; readonly predicates: readonly Node[]; readonly outer: ReadonlySet<string> }[] = [];
    const collect = (node: Node, outermost: Node | null): void => {
        if (node.type === "CallExpression" && createdBy(node, locals) === "system") {
            const declaration = literalOf(node.arguments[0]);
            const predicates = declaration === undefined || node.arguments.length < 2 ? [] : predicatesOf(declaration, module);
            if (predicates.length > 0) {
                const outer = new Set<string>();
                if (outermost !== null) declaredIn(outermost, name => outer.add(name));
                sites.push({ call: node, predicates, outer });
            }
        }
        for (const child of children(node)) collect(child, outermost ?? (isFunction(node) ? node : null));
    };
    collect(program, null);
    for (const { call, predicates, outer } of sites) {
        let read: Set<string> | null = new Set<string>();
        for (const predicate of predicates) {
            for (;;) {
                try {
                    checkPredicate(predicate, module, link, outer, specifier => specifiers.has(specifier));
                    break;
                } catch (error) {
                    if (!isPending(error)) throw error;
                    await error.pending;
                }
            }
            const used = usedBy(empty, predicate, module.bindings, { row: -1, context: 1 }).resources;
            if (used !== null && (used.write.size > 0 || used.reduce.size > 0 || used.mutate.size > 0)) fail(predicate, "a filter predicate only reads resources");
            if (used === null || read === null) read = null;
            else for (const key of used.read) read.add(key);
        }
        reads.set(call, read);
    }
};

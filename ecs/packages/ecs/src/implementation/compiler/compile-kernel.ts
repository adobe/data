// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node, ObjectExpression } from 'estree';
import { bind } from './bind.js';
import { expression } from './expression.js';
import { fail } from './failure.js';
import type { Link } from './link.js';
import type { PackageCopies } from './package-copies.js';
import { createLists, type KeyImport } from './lists.js';
import type { Module } from './module-scope.js';
import { resolve, type Out } from './out.js';
import type { Expression, Statement } from './ir.js';
import { localName, printExpression, printStatements } from './print.js';
import { printProgram, programDeclarations, type LookupLeaf } from './print-program.js';
import { toProgram } from './program.js';
import { serialize } from './serialize.js';
import { unconditionalChunks } from './stamps.js';
import { blockShift, chunkShift, type Program } from '../world/kernel.js';
import { rootScope } from './scope.js';
import { signature, type Signature } from './signature.js';
import type { Reduction } from '../../interface/resource/reduction.js';
import { rowLabel, statement } from './statement.js';
import { createUnit } from './unit.js';
import type { Value } from './value.js';

/** Whether an expression makes an array or a record, which a row would otherwise make anew. */
const made = (expression: Expression): boolean => expression.kind === "observe" ? made(expression.value) : expression.kind === "array" || expression.kind === "record";

/** Whether an expression is made of literals alone: numbers, booleans, strings, nullish values, and arrays and records of them. */
const literal = (expression: Expression): boolean => {
    switch (expression.kind) {
        case "number": case "boolean": case "string": case "nullish": return true;
        case "observe": return literal(expression.value);
        case "array": return expression.items.every(literal);
        case "record": return expression.fields.every(([, item]) => literal(item));
        default: return false;
    }
};

/** Whether an expression is the same for every row of a call: of literals, its arguments, resources, shared values and `hoisted` locals. */
const invariant = (expression: Expression, hoisted: ReadonlySet<number>): boolean => {
    const same = (item: Expression): boolean => invariant(item, hoisted);
    switch (expression.kind) {
        case "number": case "boolean": case "string": case "nullish": case "args": case "resource": case "shared": return true;
        case "local": return hoisted.has(expression.local);
        case "observe": case "lane": return same(expression.value);
        case "unary": return same(expression.operand);
        case "binary": case "logical": return same(expression.left) && same(expression.right);
        case "conditional": return same(expression.test) && same(expression.consequent) && same(expression.alternate);
        case "math": return expression.arguments.every(same);
        case "array": return expression.items.every(same);
        case "record": return expression.fields.every(([, item]) => same(item));
        default: return false;
    }
};

/** A row body giving each row's entity one command, the same for every row: the command, its keys and their values. */
type UniformCommand = {
    readonly command: 1 | 2 | 3;
    readonly keys: readonly number[];
    readonly values: readonly (Expression | undefined)[];
    /** Constants the values read, the same for every row, set once before the command. */
    readonly constants: readonly Statement[];
};

/**
 * The command a row body gives each row's entity when that is all it does, its values the same for every row, so a
 * call issues it for all its rows at once; null for any other body.
 */
const uniformCommand = (body: readonly Statement[], entity: number | undefined, hoisted: ReadonlySet<number>): UniformCommand | null => {
    if (entity === undefined) return null;
    const entityLocals = new Set<number>();
    const same = new Set(hoisted);
    const constants: Statement[] = [];
    let begun: UniformCommand | null = null;
    const keys: number[] = [];
    const values: (Expression | undefined)[] = [];
    const isEntity = (item: Expression): boolean => item.kind === "column" ? item.column === entity : item.kind === "local" && entityLocals.has(item.local);
    for (const item of body) {
        if (begun === null && item.kind === "set" && item.declare === "const" && isEntity(item.value)) entityLocals.add(item.local);
        else if (begun === null && item.kind === "set" && item.declare === "const" && invariant(item.value, same)) {
            same.add(item.local);
            constants.push(item);
        }
        else if (begun === null && item.kind === "begin" && isEntity(item.entity)) begun = { command: item.command, keys, values, constants };
        else if (begun !== null && item.kind === "component") {
            keys.push(item.key);
            values.push(undefined);
        }
        else if (begun !== null && item.kind === "value" && invariant(item.value, same)) {
            keys.push(item.key);
            values.push(item.value);
        }
        else return null;
    }
    return begun;
};

/** A kernel body takes its row, its context and its input, the run's arguments. */
const parameterValues: readonly Value[] = [{ kind: "row" }, { kind: "context" }, { kind: "dynamic", expression: { kind: "args", path: [] } }];

/**
 * One compiled kernel: `description(url)` is the source of its `KernelDescription`, with keys as the declaration's
 * identifiers and `program` lowered from the same statements as the JS; `create` is the source of
 * `KernelModule.create`, which references no module bindings and uses `keys[k]` only as opaque property keys.
 */
export type CompiledKernel = {
    readonly description: (url: string) => string;
    readonly create: string;
    readonly explain: () => KernelExplanation;
    /** The keys the description names that the kernel's module doesn't bind, which the module must import. */
    readonly imports: readonly KeyImport[];
};

/**
 * What describing a kernel needs of its compiling (`describe.ts`), made only when asked: its statements, its program
 * with its locals named, or why it has none, and its columns and lookups by their keys' bindings.
 */
export type KernelExplanation = {
    readonly statements: readonly Statement[];
    readonly program: Program | null;
    /** Why it has no program, when it has none for a reason other than its statements. */
    readonly unprogrammed: string | null;
    /** Each column by its identity: `entity`, `field <key> <path>`, or `changed`, `chunks`, `blocks` or `present` and its key. */
    readonly columns: readonly string[];
    readonly upColumns: readonly string[];
    readonly signature: Signature;
    /** Each accumulator's operator, in its description's `reductions` order. */
    readonly operators: readonly Reduction[];
};

/**
 * Statements a GPU kernel can't contain: WGSL has no labeled multi-level branches, and loops aren't supported yet.
 * Intrinsic regions emit their builtin, not their body.
 */
const loops = (statements: readonly Program.Statement[]): boolean => statements.some(statement => {
    switch (statement.kind) {
        case "block": case "loop": case "branch": case "branchIf": case "find": return true;
        case "if": return loops(statement.consequent) || loops(statement.alternate);
        default: return false;
    }
});

/** `target` "gpu" also checks, before anything runs, what only a GPU kernel can't do; schemas are checked at registration. */
export const compileKernel = (declaration: ObjectExpression, body: Node, module: Module, target: "cpu" | "gpu" = "cpu", link: Link | null = null, tried = false, packages: PackageCopies | null = link?.packages ?? null): CompiledKernel => {
    if (body.type !== "ArrowFunctionExpression" && body.type !== "FunctionExpression") {
        return fail(body, "a kernel body must be an inline function");
    }
    if (body.async || body.generator) return fail(body, "a kernel body can't be async or a generator");
    if (body.params.length > 3) return fail(body, "a kernel body takes its row, context and input");
    const compileBody = (readInPlace: ReadonlySet<number>) => {
        const lists = createLists(module, link, [declaration, body]);
        const unit = createUnit(signature(declaration, module.bindings, lists), module, lists, expression, statement, link, target, tried, packages, readInPlace);
        const scope = rootScope(unit, false);
        const prelude: Out = [];
        const rows: Out = [];
        body.params.forEach((param, index) => bind(param, parameterValues[index] ?? { kind: "row" }, "const", scope, index === 0 ? rows : prelude));
        if (body.body.type === "BlockStatement") {
            for (const item of body.body.body) statement(item, scope, rows);
        } else {
            statement({ type: "ExpressionStatement", expression: body.body, start: body.body.start, end: body.body.end }, scope, rows);
        }
        return { unit, prelude, rows };
    };
    // Which resources the body writes shows only once it's compiled, so a body that writes any is compiled again.
    const first = compileBody(new Set());
    const { unit, prelude, rows } = first.unit.resourceWrites.size === 0 ? first : compileBody(first.unit.resourceWrites);
    const statements = [...resolve(prelude), ...resolve(rows)];
    // A command's value made of literals alone, as `{ x: 0, y: 0 }`, is the same for every row, and values are immutable,
    // so it's made once per call rather than once per row.
    const assigned = new Map<number, number>();
    const countSets = (body: readonly Statement[]): void => {
        for (const item of body) {
            if (item.kind === "set") assigned.set(item.local, (assigned.get(item.local) ?? 0) + 1);
            else if (item.kind === "if") { countSets(resolve(item.consequent)); countSets(resolve(item.alternate)); }
            else if (item.kind === "block" || item.kind === "loop" || item.kind === "intrinsic") countSets(resolve(item.body));
        }
    };
    countSets(resolve(rows));
    const hoisted = resolve(rows).filter(item => item.kind === "set" && item.declare === "const" && assigned.get(item.local) === 1 && made(item.value) && literal(item.value));
    const perRow = resolve(rows).filter(item => !hoisted.includes(item));
    for (const [chunks, perCall] of unconditionalChunks(perRow)) unit.stampedPerCall.set(chunks, perCall);
    const kernel = printStatements(unit, perRow);

    // Which optional components a call's archetype has is the same for every row, so a kernel with them runs loops
    // specialized for all present and all absent, and the general one only for archetypes with some of them.
    const specialized = unit.presences.size === 0 ? null : ([true, false] as const).map(present => {
        unit.presentAs = present;
        const body = printStatements(unit, perRow);
        unit.presentAs = null;
        return body;
    });
    const preludeCode = printStatements(unit, [...resolve(prelude), ...hoisted]);
    const accumulators = unit.accumulators.map(entry => entry.local);
    const { signature: { resources, lookups, up, ordered, filtered, reduced }, columns, booleans, keys } = unit;
    /** Whether it runs a list of rows, which needn't be consecutive: `up`'s depth order, or an index's. */
    const listed = up !== null || ordered;
    /** Locals each call sets once, before its rows. */
    const perCall = new Set([...resolve(prelude), ...hoisted].flatMap(item => item.kind === "set" ? [item.local] : []));
    // A body that only gives each row's entity the same command issues it for the call's rows at once.
    const uniform = listed || unit.presences.size > 0 || unit.stampedPerCall.size > 0 || unit.accumulators.length > 0 ? null
        : uniformCommand(perRow, unit.columnIndex.get("entity"), perCall);
    // WASM doesn't read components an archetype may lack yet, so such a kernel runs as JS.
    // WASM reads a lookup's rows only where every component it reads is there.
    const optionalListed = unit.optionalColumns.size + unit.presences.size > 0 && listed;
    /** By lookup, the indexes in its read of the components an entity it finds may lack. */
    const optionalReads = (lookup: number): ReadonlySet<number> => {
        const declared = unit.signature.lookups[lookup];
        return new Set(declared === undefined ? [] : declared.read.flatMap((name, read) => declared.optionalComponents.includes(name) ? [read] : []));
    };
    const program = optionalListed ? null : toProgram(statements, target === "gpu" ? local => localName(unit, local) : undefined, accumulators, unit.up, listed, optionalReads);
    if (target === "gpu") {
        if (lookups.length > 0) fail(declaration, "a GPU kernel can't use lookups yet");
        if (filtered) fail(declaration, "a GPU kernel can't use change filters yet");
        if (reduced.length > 0) fail(declaration, "a GPU kernel can't use reductions yet");
        if (program === null) fail(body, "a GPU kernel can't issue commands or use values that aren't numbers or booleans");
        else if (loops(program.body)) fail(body, "a GPU kernel can't use loops or labeled blocks yet");
    }
    // Chunk, block and presence columns aren't read at a row's element.
    const strided = columns.flatMap((column, index) => unit.chunks.has(index) || unit.blocks.has(index) || column.startsWith("{ kind: \"present\"") ? [] : [index]);
    const locals = [
        ...columns.map((_, index) => `const c${index} = columns[${index}];`),
        // Whether this call's archetype has each optional component, whose column is empty where it doesn't.
        ...[...unit.presences.values()].map(index => `const q${index} = c${index}.length !== 0;`),
        ...resources.map((_, index) => `const r${index} = resources[${index}];`),
        // Each call's archetype's values of the shared components it reads.
        ...unit.signature.shared.map((_, index) => `const h${index} = shared[${index}];`),
        ...lookups.map((_, index) => `const l${index} = lookups[${index}];`),
        ...unit.spawns.map((_, index) => `const spawn${index} = commands.spawners[${index}];`),
        // A call's rows share one parent archetype, whose columns `up` reads at each row's parent row `p`.
        ...unit.up === null ? [] : [
            `const ${localName(unit, unit.up)} = found ? true : null;`,
            ...unit.upColumns.map((_, index) => `const u${index} = upColumns[${index}];`),
        ],
    ];
    const presences = [...unit.presences.values()];
    /** The row loop around a body. */
    const loop = (body: string): string => [
        listed
            ? `${rowLabel}: for (let n = start; n < end; n++) { const i = rows[n], p = parents[n]; ${[...strided.map(index => `const x${index} = i * s${index} + o${index};`), ...[...unit.stampedPerCall].map(([chunks, { blocks, when }]) => `${when === null ? "" : `if (q${when}) `}{ c${blocks}[i >> ${blockShift}] = tick; c${chunks}[i >> ${chunkShift}] = tick; }`)].join(" ")}`
            : `${rowLabel}: for (let ${["i = start", ...strided.map(index => `x${index} = start * s${index} + o${index}`)].join(", ")}; i < end; ${["i++", ...strided.map(index => `x${index} += s${index}`)].join(", ")}) {`,
        body,
        "}",
    ].join("\n");
    // A body whose lookups are all by entity reads the leaves it reads of what they find, printed from its program, where
    // every lookup can (`find`) and every leaf is in linear memory; otherwise as written.
    const handleLookups = new Map<number, number>();
    const collectFinds = (statements: readonly Program.Statement[]): void => {
        for (const item of statements) {
            if (item.kind === "find") handleLookups.set(item.handle, item.lookup);
            else if (item.kind === "if") { collectFinds(item.consequent); collectFinds(item.alternate); }
            else if (item.kind === "block" || item.kind === "loop" || item.kind === "intrinsic") collectFinds(item.body);
        }
    };
    if (program !== null) collectFinds(program.body);
    const lookupLeaves: LookupLeaf[] = [];
    const programmed = program === null || lookups.length === 0 || listed || lookups.some(lookup => lookup.index || lookup.watches)
        || unit.presences.size > 0 || unit.optionalColumns.size > 0 || uniform !== null ? null
        : printProgram(unit, program, handleLookups, lookupLeaves);
    /** Issues a uniform command for the call's rows at once, by the entity column's stride and offset. */
    const uniformRows = ({ command, values, constants }: UniformCommand): string => {
        const entity = unit.columnIndex.get("entity") ?? fail(declaration, "a uniform command without an entity column");
        const printed = values.map(item => item === undefined ? "undefined" : printExpression(unit, item, false));
        // Only rows evaluate the values, as a loop would.
        return `if (start < end) {\n${printStatements(unit, constants)}\ncommands.rows(${command}, c${entity}, start, end, s${entity}, o${entity}, uniformKeys, [${printed.join(", ")}]);\n}`;
    };
    const explain = (): KernelExplanation => ({
        statements,
        program: program === null ? null : target === "gpu" ? program : toProgram(statements, local => localName(unit, local), accumulators, unit.up, listed, optionalReads),
        unprogrammed: optionalListed ? "WASM doesn't read optional components of rows run as a list, in `up`'s or an index's order, yet" : null,
        columns: [...unit.columnIndex.keys()],
        upColumns: [...unit.upColumnIndex.keys()],
        signature: unit.signature,
        operators: unit.accumulators.map(entry => unit.signature.reduced[entry.reduced]?.operator ?? fail(declaration, "unknown reduction")),
    });
    return {
        explain,
        imports: unit.lists.imports(),
        description: url => [
            "{",
            `columns: [${columns.join(", ")}],`,
            `shapes: [${[...unit.shapes].join(", ")}],`,
            ...unit.lookupShapes.size === 0 ? [] : [`lookupShapes: [${[...unit.lookupShapes].join(", ")}],`],
            `resources: [${resources.join(", ")}],`,
            ...unit.resourceWrites.size === 0 ? [] : [`writes: ${JSON.stringify([...unit.resourceWrites].sort((a, b) => a - b))},`],
            ...unit.signature.shared.length === 0 ? [] : [`shared: [${unit.signature.shared.join(", ")}],`],
            `lookups: [${lookups.map(lookup => JSON.stringify(lookup.name)).join(", ")}],`,
            ...unit.probes.length === 0 ? [] : [`probes: [${unit.probes.join(", ")}],`, `rowLeaves: [${unit.rowLeaves.join(", ")}],`],
            ...up === null ? [] : ["up: true,", `upColumns: [${unit.upColumns.join(", ")}],`],
            ...ordered ? ["ordered: true,"] : [],
            `keys: [${keys.join(", ")}],`,
            `spawns: ${JSON.stringify(unit.spawns)},`,
            `structuredValues: ${JSON.stringify([...unit.structuredValues].map(name => unit.keys.indexOf(name)).sort((a, b) => a - b))},`,
            `url: ${url},`,
            `program: ${serialize(program)},`,
            `reducedShapes: [${[...unit.reducedShapes].join(", ")}],`,
            `reductions: [${unit.accumulators.map(entry => {
                const { resource, operator } = reduced[entry.reduced] ?? fail(declaration, "unknown reduction");
                return `{ resource: ${resource}, operator: ${JSON.stringify(operator)}, path: ${JSON.stringify(entry.path)} }`;
            }).join(", ")}],`,
            "}",
        ].join("\n"),
        // Per-registration constants live in the closure. Each column's element index `i * s + o` is strength-reduced to
        // an induction variable in the loop update, which `continue rows` still runs.
        create: [
            "(booleans, strides, offsets, upBooleans, upStrides, upOffsets, labels) => {",
            ...[...booleans].map(index => `const b${index} = booleans[${index}];`),
            ...unit.optionalColumns.size + unit.presences.size === 0 ? [] : [
                "const absent = k => { throw new Error(`An entity lacks \"${labels[k]}\", optional in its system: add it with commands.add rather than assigning it.`); };",
            ],
            ...[...unit.upBooleans].map(index => `const ub${index} = upBooleans[${index}];`),
            ...unit.upColumns.map((_, index) => `const us${index} = upStrides[${index}], uo${index} = upOffsets[${index}];`),
            ...strided.map(index => `const s${index} = strides[${index}], o${index} = offsets[${index}];`),
            ...uniform === null ? [] : [`const uniformKeys = [${uniform.keys.join(", ")}];`],
            // Each lookup through an index's site holds its list and rows in handles its reader fills, made once.
            ...[...unit.handles].map(handle => `const ${localName(unit, handle)} = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, h: 0 };`),
            "return (columns, start, end, resources, lookups, keys, args, commands, tick, partials, partial, rows, parents, upColumns, found, shared) => {",
            ...locals,
            preludeCode,
            ...accumulators.map((local, k) => `let ${localName(unit, local)} = partials[partial + ${k}];`),
            // A kernel that runs a list of rows, which needn't be consecutive, stamps each row's own block and chunk.
            ...listed ? [] : [...unit.stampedPerCall].flatMap(([chunks, { blocks, when }]) => [
                `if (${when === null ? "" : `q${when} && `}start < end) for (let k = start >> ${blockShift}, last = (end - 1) >> ${blockShift}; k <= last; k++) c${blocks}[k] = tick;`,
                `if (${when === null ? "" : `q${when} && `}start < end) for (let k = start >> ${chunkShift}, last = (end - 1) >> ${chunkShift}; k <= last; k++) c${chunks}[k] = tick;`,
            ]),
            ...programmed !== null ? [
                "const noStorages = [], noView = new Float64Array(0);",
                ...lookupLeaves.map(({ lookup, read, path }, k) => `const leaf${k} = l${lookup}.leaf?.(${read}, ${JSON.stringify(path)}) ?? null, lv${k} = leaf${k}?.view ?? null, lu${k} = leaf${k}?.stride ?? 0, lo${k} = leaf${k}?.offset ?? 0, lb${k} = leaf${k}?.boolean ?? false;`),
                `if (${[...lookups.map((_, k) => `l${k}.find !== undefined`), ...lookupLeaves.flatMap((leaf, k) => leaf.root ? [] : [`lv${k} !== null`])].join(" && ")}) {`,
                // The program's accumulators carry the fold, from and back to the body's own, which end the call.
                ...(program?.reductions ?? []).map((local, k) => `let p${local} = ${localName(unit, accumulators[k] ?? -1)};`),
                program === null ? "" : programDeclarations(program, lookupLeaves),
                loop(programmed),
                ...(program?.reductions ?? []).map((local, k) => `${localName(unit, accumulators[k] ?? -1)} = p${local};`),
                "} else {", loop(kernel), "}",
            ] : uniform !== null ? [uniformRows(uniform)] : specialized === null ? [loop(kernel)] : [
                `if (${presences.map(index => `q${index}`).join(" && ")}) {`, loop(specialized[0]),
                `} else if (${presences.map(index => `!q${index}`).join(" && ")}) {`, loop(specialized[1]),
                "} else {", loop(kernel), "}",
            ],
            ...accumulators.map((local, k) => `partials[partial + ${k}] = ${localName(unit, local)};`),
            "};",
            "}",
        ].filter(line => line !== "").join("\n"),
    };
};

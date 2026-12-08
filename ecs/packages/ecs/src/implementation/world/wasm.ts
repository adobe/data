// © 2026 Adobe. MIT License. See /LICENSE for details.
import { blockShift, chunkShift, type Program } from './kernel.js';
import type { Reduction } from '../../interface/resource/reduction.js';
import { bytesOf, isNarrow, isSigned, type View } from '../../interface/registry/layout.js';
import type { TypedArrays } from '../../interface/schema/schema.js';
import { forwardLocals } from './forward-locals.js';
import { withoutIntrinsics } from './intrinsics.js';
import { entityWords } from './entities.js';

type Expression = Program.Expression;
type Statement = Program.Statement;

/** What a value is, for strict equality: JS `true === 1` is false, but both are 1 here. */
export type Type = "number" | "boolean" | "mixed";

/**
 * Where column `k`'s value for a row is: at its address plus `row * stride + offset` bytes, through `view`.
 * Entity columns are dense f64 and tick columns dense u32. `boolean` columns read as 0 or 1.
 */
export type WasmColumn = {
    readonly view: View;
    readonly stride: number;
    readonly offset: number;
    readonly boolean: boolean;
    /** Columns of one component share its bytes; -1 for entity and tick columns. */
    readonly component: number;
    /** A tick column nothing observes: its stamps are dropped. */
    readonly muted?: boolean;
    /** The least and greatest integer an integer column's values are declared to hold; a value outside them is unspecified. */
    readonly range?: readonly [number, number];
    /** The entity column, whose values are integers below 2^53. */
    readonly entity?: boolean;
};

/**
 * A scalar parameter: a leaf of a resource or of `args`, the same for every call of a run, or of the call's archetype's
 * value of a shared component, `KernelDescription.shared[index]`, in `scalars` order.
 */
export type WasmScalar =
    | { readonly source: "resource"; readonly index: number; readonly path: readonly (number | string)[] }
    | { readonly source: "args"; readonly path: readonly (number | string)[] }
    | { readonly source: "shared"; readonly index: number; readonly path: readonly (number | string)[] };

/** The scalar parameter a resource's, the input's or a shared value's leaf is read from. */
export const scalarOfExpression = (expression: { readonly kind: "resource" | "shared"; readonly index: number; readonly path: readonly (number | string)[] } | { readonly kind: "args"; readonly path: readonly (number | string)[] }): WasmScalar =>
    expression.kind === "args" ? { source: "args", path: expression.path } : { source: expression.kind, index: expression.index, path: expression.path };

/**
 * A lookup's directory in shared memory: one record of `1 + reads + watched` i32 words per archetype id, a match flag,
 * then the column address of each component the lookup reads, then the `changed` tick column address of each it
 * watches, 0 for one keeping no ticks. `leaf` places a scalar leaf of read component `read`; read `reads` of a lookup
 * that watches is its `changed`. `structured` is whether read component `read` is a tuple or struct of leaves in
 * linear memory, whose values are always truthy.
 */
export type WasmLookup = {
    readonly reads: number;
    readonly watched?: number;
    /** The reads it writes, whose `changed`, chunk and block tick columns' addresses its records hold after the watched ones. */
    readonly written?: readonly number[];
    readonly leaf: (read: number, path: readonly (number | string)[]) => Omit<WasmColumn, "component"> | null;
    readonly structured: (read: number) => boolean;
};

/** Where a probe's value goes in the key's words, and the stored type it's converted to first. */
export type WasmKeyValue = { readonly word: number; readonly scalar: "f32" | "f64" | "i32" | "u32" | "boolean"; readonly view: View };

/**
 * A call site of a lookup through an index: where its values go in the key's words, in order. A hash index takes the
 * whole key; a sorted one a prefix, the first `prefixWords` words compared, and possibly a comparison on the next
 * part, each operator's operand values and the words compared with them.
 */
export type WasmProbe = {
    readonly values: readonly WasmKeyValue[];
    readonly prefixWords: number;
    readonly comparisons: readonly { readonly operator: string; readonly values: readonly WasmKeyValue[]; readonly words: number }[] | null;
};

/**
 * A lookup through an index: its structure, its key's words, what a hash index's bucket records or a sorted index's
 * entries hold per entry, its probes, the leaves bodies read of its rows (read index and column), and how many
 * components it watches. Its directory records are a match flag, the archetype's entities address, then each read's.
 */
export type WasmIndexLookup = {
    readonly kind: "hash" | "sorted";
    readonly words: number;
    readonly stride: number;
    readonly probe: (probe: number) => WasmProbe | null;
    readonly rowLeaf: (leaf: number) => { readonly read: number; readonly column: Omit<WasmColumn, "component"> } | null;
    readonly watched: number;
};

/** The parameters each lookup through an index takes, after the lookup parameters, all as f64. */
export const indexParameterCount = (lookup: WasmIndexLookup): number => lookup.kind === "hash" ? 7 + lookup.watched : 11 + lookup.watched;

export type WasmKernel = {
    /** Compile asynchronously: browsers limit synchronous compiles on the main thread. */
    readonly bytes: Uint8Array<ArrayBuffer>;
    /** Which resource and args leaves the caller passes, after the column addresses. */
    readonly scalars: readonly WasmScalar[];
    /** The JS functions it imports, by name. */
    readonly imports: readonly string[];
    /** Whether it runs rows several at a time with SIMD: in f32 at storage precision, or in f64 as the body computes. */
    readonly vectorized: boolean;
    /**
     * How its SIMD lanes run: four f32s or two f64s a vector; `interleaved`, four rows transposed into a vector a field;
     * null when it runs a row at a time.
     */
    readonly lanes: "f32" | "f64" | "interleaved" | null;
};

/** Math functions with exact native equivalents; the rest are imported from JS so results match bit for bit. */
const native = new Set(["abs", "sqrt", "floor", "ceil", "trunc", "min", "max", "fround", "imul", "clz32"]);

/** Imported operations that aren't `Math` functions. */
const operations: { readonly [name: string]: (a: number, b: number) => number } = {
    remainder: (a, b) => a % b,
    power: (a, b) => a ** b,
};

/** No shared values: a call of a kernel reading none, or before its archetype is known. */
export const noSharedValues: readonly unknown[] = [];

/**
 * Reads a scalar parameter's value from the resources and args of a run, and the shared values of the call's
 * archetype; booleans become 0 or 1.
 */
export const scalarValue = (scalar: WasmScalar, resources: readonly unknown[], args: unknown, shared: readonly unknown[] = noSharedValues): number => {
    let value: unknown = scalar.source === "args" ? args : scalar.source === "shared" ? shared[scalar.index] : resources[scalar.index];
    for (const key of scalar.path) value = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
    return Number(value);
};

/** Reads each scalar parameter's value from the resources and args of a run, and a call's shared values. */
export const scalarValues = (scalars: readonly WasmScalar[], resources: readonly unknown[], args: unknown, shared: readonly unknown[] = noSharedValues): number[] =>
    scalars.map(scalar => scalarValue(scalar, resources, args, shared));

/** The `run` export of an instantiated kernel module: `lastRun` below 0 passes every row. */
export type WasmRun = (start: number, end: number, tick: number, lastRun: number, ...values: number[]) => void;

export const instantiateWasm = async (module: WebAssembly.Module, memory: WebAssembly.Memory, imports: readonly string[]): Promise<WasmRun> => {
    const instance = await WebAssembly.instantiate(module, { env: { memory }, math: importsOf(imports) });
    const run: unknown = instance.exports.run;
    if (typeof run !== "function") throw new Error("A WASM kernel has no run export.");
    // The generator always exports `run` with this signature.
    return run as WasmRun;
};

/** The JS functions a kernel's imports name. */
export const importsOf = (names: readonly string[]): { readonly [name: string]: (...values: number[]) => number } => {
    const functions: { [name: string]: (...values: number[]) => number } = {};
    for (const name of names) {
        const operation = operations[name];
        const math: unknown = Reflect.get(Math, name);
        if (operation !== undefined) functions[name] = operation;
        else if (typeof math === "function") functions[name] = (...values: number[]) => Number(Reflect.apply(math, Math, values));
    }
    return functions;
};

// Opcodes.
const op = {
    block: 0x02, loop: 0x03, if: 0x04, else: 0x05, end: 0x0b, br: 0x0c, brIf: 0x0d, call: 0x10, drop: 0x1a, select: 0x1b,
    localGet: 0x20, localSet: 0x21, localTee: 0x22,
    i32Load: 0x28, f32Load: 0x2a, f64Load: 0x2b, i32Load8s: 0x2c, i32Load8u: 0x2d, i32Load16s: 0x2e, i32Load16u: 0x2f, i32Store: 0x36, f32Store: 0x38, f64Store: 0x39, i32Store8: 0x3a, i32Store16: 0x3b, f64Nearest: 0x9e,
    i32Const: 0x41, f64Const: 0x44, i32ReinterpretF32: 0xbc, i64ReinterpretF64: 0xbd, i32LtU: 0x49, i32GtU: 0x4b, i32LeU: 0x4d, i32GtS: 0x4a, f64Load2: 0x2b,
    i32Eqz: 0x45, i32GeS: 0x4e,
    i64Eq: 0x51, i64Ne: 0x52, i64LtS: 0x53, i64GtS: 0x55, i64LeS: 0x57, i64GeS: 0x59,
    f64Eq: 0x61, f64Ne: 0x62, f64Lt: 0x63, f64Gt: 0x64, f64Le: 0x65, f64Ge: 0x66,
    i32Eq: 0x46, i32LtS: 0x48, i32LeS: 0x4c, i32Clz: 0x67, i32Ctz: 0x68, i32Popcnt: 0x69, i32Add: 0x6a, i32Sub: 0x6b, i32Mul: 0x6c, i32And: 0x71, i32Or: 0x72, i32Xor: 0x73, i32Shl: 0x74, i32ShrS: 0x75, i32ShrU: 0x76,
    f64Abs: 0x99, f64Neg: 0x9a, f64Ceil: 0x9b, f64Floor: 0x9c, f64Trunc: 0x9d, f64Sqrt: 0x9f,
    f64Add: 0xa0, f64Sub: 0xa1, f64Mul: 0xa2, f64Div: 0xa3, f64Min: 0xa4, f64Max: 0xa5,
    i64Add: 0x7c, i64Sub: 0x7d, i64Mul: 0x7e, i64ExtendI32S: 0xac, i64ExtendI32U: 0xad, i32RemS: 0x6f, i32RemU: 0x70,
    i32WrapI64: 0xa7, i32GeU: 0x4f, i32Ne: 0x47, i64Const: 0x42, i64ShrS: 0x87, i64ShrU: 0x88, i64RemS: 0x81, f64ConvertI64S: 0xb9, f64ConvertI64U: 0xba, f64Copysign: 0xa6, f32DemoteF64: 0xb6, f32Const: 0x43, f32Neg: 0x8c, f32Add: 0x92, f32Sub: 0x93, f32Mul: 0x94, f32Div: 0x95, f64ConvertI32S: 0xb7, f64ConvertI32U: 0xb8, f64PromoteF32: 0xbb,
} as const;
/** The bytes of an entity index's record in the entity table. */
const entityRecordBytes = 4 * entityWords;

const f64Type = 0x7c;
const i32Type = 0x7f;
const i64Type = 0x7e;
const f32Type = 0x7d;
/** Saturating truncations, 0xfc-prefixed opcodes. */
const i64TruncSatF64S = [0xfc, 0x06];
const i32TruncSatF64S = [0xfc, 0x02];
const truncations = { i32TruncSatF64U: [0xfc, 0x03], i64TruncSatF64U: [0xfc, 0x07] } as const;

const unsigned = (value: number): number[] => {
    const bytes: number[] = [];
    do {
        let byte = value & 0x7f;
        value = Math.floor(value / 128);
        if (value !== 0) byte |= 0x80;
        bytes.push(byte);
    } while (value !== 0);
    return bytes;
};

/** An integer view's load, extending to i32 by its signedness, and its alignment's log2. */
const integerLoad = (view: View): readonly [number, number] =>
    view === "u8" ? [op.i32Load8u, 0] : view === "i8" ? [op.i32Load8s, 0] : view === "u16" ? [op.i32Load16u, 1] : view === "i16" ? [op.i32Load16s, 1] : [op.i32Load, 2];

/** An integer view's store, keeping the low bits as a typed array's does, and its alignment's log2. */
const integerStore = (view: View): readonly [number, number] =>
    view === "u8" || view === "i8" ? [op.i32Store8, 0] : view === "u16" || view === "i16" ? [op.i32Store16, 1] : [op.i32Store, 2];

/** Whether a view holds integers. */
const integerView = (view: View): boolean => view !== "f32" && view !== "f64";

const signed = (value: number): number[] => {
    const bytes: number[] = [];
    for (;;) {
        const byte = value & 0x7f;
        value >>= 7;
        if ((value === 0 && (byte & 0x40) === 0) || (value === -1 && (byte & 0x40) !== 0)) return [...bytes, byte];
        bytes.push(byte | 0x80);
    }
};

/** An integer's signed LEB128 bytes as an i64 immediate: exact to 2^53 in magnitude, past the 32 bits `signed` keeps. */
const signed64 = (value: number): number[] => {
    const bytes: number[] = [];
    let rest = BigInt(value);
    for (;;) {
        const byte = Number(rest & 0x7fn);
        rest >>= 7n;
        if ((rest === 0n && (byte & 0x40) === 0) || (rest === -1n && (byte & 0x40) !== 0)) return [...bytes, byte];
        bytes.push(byte | 0x80);
    }
};

const float64 = (value: number): number[] => [...new Uint8Array(new Float64Array([value]).buffer)];
const name = (text: string): number[] => {
    const bytes = [...new TextEncoder().encode(text)];
    return [...unsigned(bytes.length), ...bytes];
};
const vector = (items: readonly (readonly number[])[]): number[] => [...unsigned(items.length), ...items.flat()];
const section = (id: number, content: readonly number[]): number[] => [id, ...unsigned(content.length), ...content];


/**
 * Thrown inside generation when a program needs something WASM can't match exactly, saying what; the JS kernel is used
 * instead. Only failing generation makes one.
 */
const reasons = new WeakMap<object, string>();
const unsupported = (reason: string): Error => {
    const error = new Error(reason);
    reasons.set(error, reason);
    return error;
};
/** Thrown when a program can't run four rows at a time; the scalar loop handles every row instead. */
const notVectorizable = Symbol("notVectorizable");

/** How a kernel's rows run: `scalar` one at a time, or with SIMD, as `generateWasmOrReason`'s loops describe. */
type Mode = "rows" | "interleaved" | "lanes" | "scalar";

const join = (a: Type, b: Type): Type => a === b ? a : "mixed";

const integerComparisons = { "<": op.i32LtS, ">": op.i32GtS, "<=": op.i32LeS, ">=": op.i32GeS, "==": op.i32Eq, "!=": op.i32Ne, "===": op.i32Eq, "!==": op.i32Ne } as const;
const unsignedComparisons = { "<": op.i32LtU, ">": op.i32GtU, "<=": op.i32LeU, ">=": op.i32GeU, "==": op.i32Eq, "!=": op.i32Ne, "===": op.i32Eq, "!==": op.i32Ne } as const;
const integer64Comparisons = { "<": op.i64LtS, ">": op.i64GtS, "<=": op.i64LeS, ">=": op.i64GeS, "==": op.i64Eq, "!=": op.i64Ne, "===": op.i64Eq, "!==": op.i64Ne } as const;

const bitwise = { "&": op.i32And, "|": op.i32Or, "^": op.i32Xor, "<<": op.i32Shl, ">>": op.i32ShrS, ">>>": op.i32ShrU } as const;

/** A value that is always a 32-bit integer, signed or unsigned, which WASM keeps as the i32 of its bits. */
type IntegerKind = "i32" | "u32";

/** The operators whose folds rotate through lanes: each one's identity, -0 for sums so a sum of -0 stays -0, and its instruction. */
const rotated = {
    "+": { value: -0, combine: op.f64Add },
    "*": { value: 1, combine: op.f64Mul },
    "min": { value: Infinity, combine: op.f64Min },
    "max": { value: -Infinity, combine: op.f64Max },
} as const;

/**
 * Generates a WASM module for a kernel program, with JS semantics: every value is an f64, and stores
 * convert as typed arrays do. Returns `null` when exact equivalence can't be guaranteed.
 *
 * The exported `run(start, end, tick, ...columnAddresses, ...scalars)` processes rows `start` to `end`.
 */
export const generateWasm = (...parameters: Parameters<typeof generateWasmOrReason>): WasmKernel | null => {
    const generated = generateWasmOrReason(...parameters);
    return typeof generated === "string" ? null : generated;
};

/** A WAT identifier's characters: a name's others become `_`. */
const identifierOf = (text: string): string => text.replace(/[^A-Za-z0-9_.]/g, "_");

/**
 * As `generateWasm`, or why exact equivalence can't be guaranteed. `named` appends a name section naming the function,
 * its imports, parameters and locals, for printing it as text; the world never asks for one.
 */
/**
 * The multiplier and shift that divide a signed i32 by `divisor`, at least 2, as a multiply-high and a shift (Hacker's
 * Delight 10-1): `q = (mulhs(n, multiplier) [+ n while the multiplier is negative]) >> shift`, then `q + (n >>> 31)`.
 */
export const signedMagic = (divisor: number): { readonly multiplier: number; readonly shift: number } => {
    const two31 = 2n ** 31n;
    const d = BigInt(divisor);
    const anc = two31 - 1n - two31 % d;
    let p = 31n;
    let q1 = two31 / anc;
    let r1 = two31 - q1 * anc;
    let q2 = two31 / d;
    let r2 = two31 - q2 * d;
    let delta = 0n;
    do {
        p++;
        q1 *= 2n;
        r1 *= 2n;
        if (r1 >= anc) {
            q1++;
            r1 -= anc;
        }
        q2 *= 2n;
        r2 *= 2n;
        if (r2 >= d) {
            q2++;
            r2 -= d;
        }
        delta = d - r2;
    } while (q1 < delta || (q1 === delta && r1 === 0n));
    return { multiplier: Number(BigInt.asIntN(32, q2 + 1n)), shift: Number(p - 32n) };
};

/**
 * A multiplier below 2^32 and a shift from 32 that divide every u32 by `divisor`, at least 2, as `(n * multiplier) >> shift`
 * in 64 bits: exact where `2^shift <= multiplier * divisor <= 2^shift + 2^(shift - 32)` (Granlund and Montgomery,
 * theorem 4.2); null for a divisor none of them divides.
 */
export const unsignedMagic = (divisor: number): { readonly multiplier: number; readonly shift: number } | null => {
    const d = BigInt(divisor);
    for (let shift = 32n; shift < 64n; shift++) {
        const multiplier = ((1n << shift) + d - 1n) / d;
        if (multiplier >= 1n << 32n) return null;
        if (multiplier * d - (1n << shift) <= 1n << (shift - 32n)) return { multiplier: Number(multiplier), shift: Number(shift) };
    }
    return null;
};

/** A typed array resource as kernels address it: its elements' type and how many it has. */
export type WasmArray = { readonly name: keyof TypedArrays; readonly length: number };

export const generateWasmOrReason = (
    source: Program,
    columns: readonly WasmColumn[],
    scalarTypes: (scalar: WasmScalar) => Type | null,
    simdEnabled = true,
    filters = 0,
    lookups: readonly WasmLookup[] = [],
    /** For a program reading `up`: the columns of the parent's components it reads. */
    upColumns: readonly WasmColumn[] = [],
    /** Each accumulator's operator, in `reductions` order. */
    operators: readonly Reduction[] = [],
    /** By lookup, for those through an index, how it reads its index; null for a lookup by entity. */
    indexLookups: readonly (WasmIndexLookup | null)[] = [],
    /** By probe, its lookup: `KernelDescription.probes[k].lookup`. */
    probeLookups: readonly number[] = [],
    /**
     * Whether SIMD lanes may compute at storage precision, as only an explicit kernel's may: f32 rounds each step.
     * Without it lanes are f64, two values a vector, promoted from f32 and demoted only on store, as the body computes.
     */
    storagePrecision = false,
    /** By resource, the typed array it is, which `resourceElement` and `resourceStore` address in place; null for any other. */
    arrays: (resource: number) => WasmArray | null = () => null,
    named = false,
): WasmKernel | string => {
    // Columns of one component at one offset hold the same bytes.
    const program = forwardLocals(withoutIntrinsics(source), (a, b) => a === b
        || (columns[a] !== undefined && columns[b] !== undefined && columns[a].component >= 0 && columns[a].component === columns[b].component && columns[a].offset === columns[b].offset));
    const scalars: WasmScalar[] = [];
    const scalarIndex = new Map<string, number>();
    const imports: string[] = [];
    const scalarOf = (scalar: WasmScalar): number => {
        const key = JSON.stringify(scalar);
        let index = scalarIndex.get(key);
        if (index === undefined) {
            if (scalarTypes(scalar) === null) throw unsupported("it reads a resource or input value that isn't a number or boolean");
            index = scalars.length;
            scalars.push(scalar);
            scalarIndex.set(key, index);
        }
        return index;
    };
    const importOf = (functionName: string): number => {
        let index = imports.indexOf(functionName);
        if (index < 0) {
            index = imports.length;
            imports.push(functionName);
        }
        return index;
    };

    /** Whether read `read` of lookup `lookup` is its `changed`, after what it reads. */
    const isChanged = (lookup: number, read: number): boolean => (lookups[lookup]?.watched ?? 0) > 0 && read === lookups[lookup]?.reads;
    /** Whether any lookup watches, which then takes its `lastRun` after the other lookup parameters. */
    const watching = lookups.some(lookup => (lookup.watched ?? 0) > 0);
    /** Each handle's lookup, from the `find`s into it; a handle used by two lookups isn't supported. */
    const lookupOfHandle = new Map<number, number>();
    const claim = (handle: number, lookup: number): void => {
        const existing = lookupOfHandle.get(handle);
        if ((existing !== undefined && existing !== lookup) || lookup >= lookups.length) throw unsupported("it reads one lookup's result through another lookup");
        lookupOfHandle.set(handle, lookup);
    };
    /** Each probe's lookup, by the probe's index. */
    const lookupOfProbe: ReadonlyMap<number, number> = new Map(probeLookups.map((lookup, probe) => [probe, lookup]));
    const collectFinds = (statements: readonly Statement[]): void => {
        for (const statement of statements) {
            if (statement.kind === "find") claim(statement.handle, statement.lookup);
            else if (statement.kind === "probe") {
                const lookup = lookupOfProbe.get(statement.probe);
                if (lookup === undefined || indexLookups[lookup] === null || indexLookups[lookup] === undefined) throw unsupported("it probes a lookup that isn't through an index");
                claim(statement.list, lookup);
                claim(statement.first, lookup);
            }
            else if (statement.kind === "listRow") {
                const lookup = lookupOfHandle.get(statement.list);
                if (lookup === undefined) throw unsupported("it reads a row of a list no lookup gave");
                claim(statement.row, lookup);
            }
            else if (statement.kind === "if") { collectFinds(statement.consequent); collectFinds(statement.alternate); }
            else if (statement.kind === "block" || statement.kind === "loop") collectFinds(statement.body);
        }
    };

    // Local types, to a fixed point over assignments.
    const localTypes: (Type | undefined)[] = new Array(program.locals);
    const typeOf = (expression: Expression): Type => {
        switch (expression.kind) {
            case "number": return "number";
            case "boolean": return "boolean";
            case "column": return columns[expression.column].boolean ? "boolean" : "number";
            case "resource": case "args": case "shared": return scalarTypes(scalarOfExpression(expression)) ?? "mixed";
            case "resourceElement": return "number";
            case "local": return localTypes[expression.local] ?? "number";
            case "unary": return expression.operator === "!" ? "boolean" : "number";
            case "binary": return ["<", ">", "<=", ">=", "==", "!=", "===", "!=="].includes(expression.operator) ? "boolean" : "number";
            case "logical": return join(typeOf(expression.left), typeOf(expression.right));
            case "conditional": return join(typeOf(expression.consequent), typeOf(expression.alternate));
            case "math": return "number";
            case "found": case "upFound": case "lookupHas": case "lookupTruthy": return "boolean";
            case "upLeaf": return upColumns[expression.column]?.boolean === true ? "boolean" : "number";
            case "lookupLeaf": {
                const lookup = lookupOfHandle.get(expression.handle);
                if (lookup !== undefined && isChanged(lookup, expression.read)) return "boolean";
                const leaf = lookup === undefined ? null : lookups[lookup]?.leaf(expression.read, expression.path);
                return leaf?.boolean === true ? "boolean" : "number";
            }
            case "listLength": case "rowEntity": return "number";
            case "listChanged": return "boolean";
            case "rowLeaf": {
                const lookup = lookupOfHandle.get(expression.handle);
                const leaf = lookup === undefined ? null : indexLookups[lookup]?.rowLeaf(expression.leaf);
                return leaf?.column.boolean === true ? "boolean" : "number";
            }
            // Regions are inlined before generating.
            case "lane": throw unsupported("it reads a GPU builtin's lane");
        }
    };
    const inferLocals = (statements: readonly Statement[]): boolean => {
        let changed = false;
        for (const statement of statements) {
            if (statement.kind === "set") {
                const type = typeOf(statement.value);
                const current = localTypes[statement.local];
                const next = current === undefined ? type : join(current, type);
                if (next !== current) {
                    localTypes[statement.local] = next;
                    changed = true;
                }
            }
            else if (statement.kind === "if") changed = inferLocals(statement.consequent) || inferLocals(statement.alternate) || changed;
            else if (statement.kind === "block" || statement.kind === "loop") changed = inferLocals(statement.body) || changed;
        }
        return changed;
    };
    for (let pass = 0; pass < program.locals + 2 && inferLocals(program.body); pass++);

    const accumulators = program.reductions ?? [];
    /**
     * Locals every assignment gives a 32-bit integer of one signedness, by the fixed point over assignments, which
     * are kept in i32 locals: `undefined` until an assignment is seen.
     */
    const integerLocals: (IntegerKind | null | undefined)[] = new Array(program.locals);
    for (const accumulator of accumulators) integerLocals[accumulator] = null;
    const integerColumn = (column: WasmColumn | undefined): IntegerKind | null =>
        column === undefined || column.boolean || !integerView(column.view) ? null : isSigned(column.view) ? "i32" : "u32";
    /**
     * Whether a value is always a 32-bit integer, and of which signedness: bitwise results, `Math.imul` and `Math.clz32`,
     * integer column reads, integer literals within 32 bits, and locals of only those. `undefined` for a local not yet
     * seen assigned, while locals are inferred.
     */
    const integerKind = (expression: Expression): IntegerKind | null | undefined => {
        const wrapped = wrappedKind(expression);
        if (wrapped !== null) return wrapped;
        switch (expression.kind) {
            case "number": {
                const { value } = expression;
                if (!Number.isInteger(value) || Object.is(value, -0)) return null;
                return value >= -(2 ** 31) && value < 2 ** 31 ? "i32" : value >= 0 && value < 2 ** 32 ? "u32" : null;
            }
            case "column": return integerColumn(columns[expression.column]);
            case "upLeaf": return integerColumn(upColumns[expression.column]);
            case "local": return integerLocals[expression.local];
            case "unary": return expression.operator === "~" ? "i32" : expression.operator === "+" ? integerKind(expression.operand) : null;
            case "binary": return expression.operator === ">>>" ? "u32" : expression.operator in bitwise ? "i32" : null;
            case "math": return expression.name === "imul" ? "i32" : expression.name === "clz32" ? "u32" : null;
            case "conditional": {
                const consequent = integerKind(expression.consequent);
                const alternate = integerKind(expression.alternate);
                return consequent === undefined ? alternate : alternate === undefined || alternate === consequent ? consequent : null;
            }
            default: return null;
        }
    };
    /**
     * At storage precision, the declared 32-bit integer kind of a value, which its arithmetic wraps at as the integers
     * it's stored as do: a field declared i32 or u32 (a u8 promotes, as a C integer does, and doesn't wrap), a local every
     * assignment gives one kind, and their sums, differences, products, remainders by a literal, negations (of i32s),
     * choices, least and greatest; a literal takes the other operand's kind. Values JS operators make 32-bit, as `>>> 0`
     * does, compute as written. Null for any other value, or a body computing as written; `undefined` while a local's
     * kind isn't yet known.
     */
    const declaredKind = (expression: Expression): IntegerKind | null | undefined => {
        if (!storagePrecision) return null;
        const literal = (operand: Expression): boolean => operand.kind === "number" && Number.isInteger(operand.value) && !Object.is(operand.value, -0) && Math.abs(operand.value) < 2 ** 31;
        /** One kind of two operands, either of which may be a literal; null when neither has a kind, or they differ. */
        const both = (left: Expression, right: Expression): IntegerKind | null | undefined => {
            const leftKind = literal(left) ? null : declaredKind(left);
            const rightKind = literal(right) ? null : declaredKind(right);
            if (leftKind === undefined || rightKind === undefined) return undefined;
            if ((leftKind === null && !literal(left)) || (rightKind === null && !literal(right))) return null;
            return leftKind === null ? rightKind : rightKind === null || rightKind === leftKind ? leftKind : null;
        };
        switch (expression.kind) {
            case "column": {
                const { view, boolean } = columns[expression.column];
                return boolean ? null : view === "i32" ? "i32" : view === "u32" ? "u32" : null;
            }
            case "local": return declaredLocals[expression.local];
            case "unary": {
                if (expression.operator !== "-") return null;
                const kind = declaredKind(expression.operand);
                return kind === undefined ? undefined : kind === "i32" ? "i32" : null;
            }
            case "binary": {
                const { operator, left, right } = expression;
                if (operator === "%") return right.kind === "number" && literal(right) && right.value !== 0 ? declaredKind(left) : null;
                return operator === "+" || operator === "-" || operator === "*" ? both(left, right) : null;
            }
            case "conditional": return both(expression.consequent, expression.alternate);
            case "math": {
                const [first, second] = expression.arguments;
                return (expression.name === "min" || expression.name === "max") && expression.arguments.length === 2 && first !== undefined && second !== undefined ? both(first, second) : null;
            }
            default: return null;
        }
    };
    /** At storage precision, the kind arithmetic on declared 32-bit integers wraps at: as `declaredKind`, for the operations that may overflow. */
    const wrappedKind = (expression: Expression): IntegerKind | null | undefined =>
        (expression.kind === "binary" && ["+", "-", "*", "%"].includes(expression.operator)) || (expression.kind === "unary" && expression.operator === "-") ? declaredKind(expression) : null;
    /** By local, the declared kind every assignment gives it, at the fixed point; `undefined` until an assignment is seen. */
    const declaredLocals: (IntegerKind | null | undefined)[] = new Array(program.locals);
    for (const accumulator of accumulators) declaredLocals[accumulator] = null;
    const inferDeclaredLocals = (statements: readonly Statement[]): boolean => {
        let changed = false;
        for (const statement of statements) {
            if (statement.kind === "set") {
                const current = declaredLocals[statement.local];
                if (current === null) continue;
                const kind = declaredKind(statement.value);
                if (kind === undefined) continue;
                const next = current === undefined || current === kind ? kind : null;
                if (next !== current) {
                    declaredLocals[statement.local] = next;
                    changed = true;
                }
            }
            else if (statement.kind === "if") changed = inferDeclaredLocals(statement.consequent) || inferDeclaredLocals(statement.alternate) || changed;
            else if (statement.kind === "block" || statement.kind === "loop") changed = inferDeclaredLocals(statement.body) || changed;
        }
        return changed;
    };
    while (inferDeclaredLocals(program.body));
    // Accumulators start at their partials, which needn't be integers.
    const integralLocals = new Array<boolean>(program.locals).fill(true).map((integral, index) => integral && !accumulators.includes(index));
    /**
     * In the arm of an `if` whose test bounds them, each local whole when finite with its bound, an integer there until
     * it's assigned again: NaN and the infinities fail every bound.
     */
    const guarded = new Map<number, number>();
    /** By local, a bound on its magnitude while it's integral: the largest of what's assigned it, at the fixed point. */
    const localBounds = new Array<number>(program.locals).fill(0);
    /**
     * A bound on the magnitude of a value that is always an integer, or null when it may not be one: integer kinds,
     * booleans, integer literals and integral locals, below 2^32, and sums, differences, products and remainders of
     * those, so `(count + 1) % 1000` is known an integer.
     */
    const integerBound = (expression: Expression): number | null => {
        const wrapped = wrappedKind(expression);
        if (wrapped !== null && wrapped !== undefined) return wrapped === "i32" ? 2 ** 31 : 2 ** 32 - 1;
        switch (expression.kind) {
            case "number": return Number.isInteger(expression.value) ? Math.abs(expression.value) : null;
            case "boolean": return 1;
            case "column": {
                const { range, entity } = columns[expression.column];
                if (entity === true) return 2 ** 53 - 1;
                if (range !== undefined && integerKind(expression) !== null) return Math.max(Math.abs(range[0]), Math.abs(range[1]));
                break;
            }
            case "local": return integralLocals[expression.local] ? localBounds[expression.local] : guarded.get(expression.local) ?? null;
            case "unary": return expression.operator === "-" || expression.operator === "+" ? integerBound(expression.operand) : expression.operator === "!" ? 1 : 2 ** 32;
            case "binary": {
                if (expression.operator in bitwise) return 2 ** 32;
                if (typeOf(expression) === "boolean") return 1;
                const left = integerBound(expression.left);
                const right = integerBound(expression.right);
                if (left === null || right === null) return null;
                switch (expression.operator) {
                    case "+": case "-": return left + right;
                    case "*": return left * right;
                    // A remainder by zero is NaN.
                    case "%": return expression.right.kind === "number" && expression.right.value !== 0 ? Math.min(left, right) : null;
                    default: return null;
                }
            }
            case "conditional": {
                const consequent = integerBound(expression.consequent);
                const alternate = integerBound(expression.alternate);
                return consequent === null || alternate === null ? null : Math.max(consequent, alternate);
            }
            case "math": {
                if (!["min", "max", "abs", "floor", "ceil", "trunc"].includes(expression.name) || expression.arguments.length === 0) break;
                const bounds = expression.arguments.map(integerBound);
                return bounds.every(bound => bound !== null) ? Math.max(...bounds.map(bound => bound ?? 0)) : null;
            }
            default: break;
        }
        const kind = integerKind(expression);
        return kind === "i32" ? 2 ** 31 : kind === "u32" ? 2 ** 32 - 1 : typeOf(expression) === "boolean" ? 1 : null;
    };
    /**
     * Whether computing a value costs no more than a few instructions and calls nothing: reads of columns, locals and
     * parameters, and operators and native `Math` on them. Values are pure, so one that's cheap may be computed where
     * it wouldn't be, as a branch-free `select` does.
     */
    const cheap = (expression: Expression, budget = { left: 24 }): boolean => {
        if (--budget.left < 0) return false;
        switch (expression.kind) {
            case "number": case "boolean": case "local": case "column": case "resource": case "args": case "shared": case "found": case "upFound": return true;
            case "unary": return cheap(expression.operand, budget);
            case "binary":
                if (expression.operator === "**" || (expression.operator === "%" && !(expression.right.kind === "number" && expression.right.value !== 0 && exactInteger(expression.left) && integral(expression.right)))) return false;
                return cheap(expression.left, budget) && cheap(expression.right, budget);
            case "logical": return cheap(expression.left, budget) && cheap(expression.right, budget);
            case "conditional": return cheap(expression.test, budget) && cheap(expression.consequent, budget) && cheap(expression.alternate, budget);
            case "math": return native.has(expression.name) && expression.arguments.every(argument => cheap(argument, budget));
            default: return false;
        }
    };
    /** Whether a value is an integer below 2^32 in magnitude. */
    const integral = (expression: Expression): boolean => {
        const bound = integerBound(expression);
        return bound !== null && bound <= 2 ** 32;
    };
    /** Whether a value is an integer f64 arithmetic computes exactly, below 2^53 in magnitude. */
    const exactInteger = (expression: Expression): boolean => {
        const bound = integerBound(expression);
        return bound !== null && bound < 2 ** 53;
    };
    const inferIntegerLocals = (statements: readonly Statement[]): boolean => {
        let changed = false;
        for (const statement of statements) {
            if (statement.kind === "set") {
                const current = integerLocals[statement.local];
                if (current === null) continue;
                const kind = integerKind(statement.value);
                // A copy of a local not yet seen assigned waits for it.
                if (kind === undefined) continue;
                const next = current === undefined || current === kind ? kind : null;
                if (next !== current) {
                    integerLocals[statement.local] = next;
                    changed = true;
                }
            }
            else if (statement.kind === "if") changed = inferIntegerLocals(statement.consequent) || inferIntegerLocals(statement.alternate) || changed;
            else if (statement.kind === "block" || statement.kind === "loop") changed = inferIntegerLocals(statement.body) || changed;
        }
        return changed;
    };
    while (inferIntegerLocals(program.body));
    const integerLocal = (index: number): IntegerKind | null => integerLocals[index] ?? null;

    // Bounds grow from 0 to the fixed point of what's assigned each local; a local whose bound still grows after
    // `widening` passes, as a counter in a loop does, or that's assigned what may not be an exact integer, isn't integral.
    const assignedValues = new Map<number, Expression[]>();
    const collectAssigned = (statements: readonly Statement[]): void => {
        for (const statement of statements) {
            if (statement.kind === "set" && integralLocals[statement.local]) assignedValues.set(statement.local, [...assignedValues.get(statement.local) ?? [], statement.value]);
            else if (statement.kind === "if") { collectAssigned(statement.consequent); collectAssigned(statement.alternate); }
            else if (statement.kind === "block" || statement.kind === "loop") collectAssigned(statement.body);
        }
    };
    collectAssigned(program.body);
    const widening = assignedValues.size + 2;
    for (let pass = 0, changed = true; changed; pass++) {
        changed = false;
        for (const [index, values] of assignedValues) {
            if (!integralLocals[index]) continue;
            let bound: number | null = 0;
            for (const value of values) {
                const own = integerBound(value);
                bound = own === null || own >= 2 ** 53 ? null : Math.max(bound, own);
                if (bound === null) break;
            }
            if (bound === null || (bound > localBounds[index] && pass >= widening)) integralLocals[index] = false;
            else if (bound > localBounds[index]) localBounds[index] = bound;
            else continue;
            changed = true;
        }
    }
    /** Locals holding an integer whenever they hold a finite number, at the fixed point: assigned integers, or `Math` roundings. */
    const wholeWhenFinite = new Array<boolean>(program.locals).fill(true).map((whole, index) => whole && !accumulators.includes(index));
    const roundsToWhole = (expression: Expression): boolean =>
        integerBound(expression) !== null
        || (expression.kind === "math" && ["trunc", "floor", "ceil", "round"].includes(expression.name) && expression.arguments.length > 0)
        || (expression.kind === "local" && wholeWhenFinite[expression.local]);
    for (let changed = true; changed;) {
        changed = false;
        for (const [index, values] of assignedValues) {
            if (wholeWhenFinite[index] && !values.every(roundsToWhole)) {
                wholeWhenFinite[index] = false;
                changed = true;
            }
        }
    }
    for (let index = 0; index < program.locals; index++) if (!assignedValues.has(index)) wholeWhenFinite[index] = false;
    /** The bounds an `if`'s test proves true of locals whole when finite, which it bounds on both sides: each an integer there. */
    const factsOf = (test: Expression): Map<number, number> => {
        const lower = new Map<number, number>();
        const upper = new Map<number, number>();
        const visit = (node: Expression): void => {
            if (node.kind === "logical" && node.operator === "&&") {
                visit(node.left);
                visit(node.right);
                return;
            }
            if (node.kind !== "binary") return;
            const { operator, left, right } = node;
            const [own, other, flipped] = left.kind === "local" ? [left, right, false] : [right, left, true];
            if (own.kind !== "local" || other.kind !== "number" || !Number.isFinite(other.value) || !wholeWhenFinite[own.local]) return;
            const below = flipped ? operator === ">" || operator === ">=" : operator === "<" || operator === "<=";
            const above = flipped ? operator === "<" || operator === "<=" : operator === ">" || operator === ">=";
            if (below) upper.set(own.local, Math.min(upper.get(own.local) ?? Infinity, other.value));
            if (above) lower.set(own.local, Math.max(lower.get(own.local) ?? -Infinity, other.value));
        };
        visit(test);
        const facts = new Map<number, number>();
        for (const [local, high] of upper) {
            const low = lower.get(local);
            if (low !== undefined) facts.set(local, Math.max(Math.abs(low), Math.abs(high)));
        }
        return facts;
    };
    /** The least and greatest integers a test proves of locals whole when finite, which it bounds on both sides. */
    const rangesOf = (test: Expression): Map<number, readonly [number, number]> => {
        const lower = new Map<number, number>();
        const upper = new Map<number, number>();
        const visit = (node: Expression): void => {
            if (node.kind === "logical" && node.operator === "&&") {
                visit(node.left);
                visit(node.right);
                return;
            }
            if (node.kind !== "binary") return;
            const { left, right } = node;
            const [own, other, flipped] = left.kind === "local" ? [left, right, false] : [right, left, true];
            if (own.kind !== "local" || other.kind !== "number" || !Number.isFinite(other.value) || !wholeWhenFinite[own.local]) return;
            const flips: { readonly [operator: string]: string } = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
            const operator = flipped ? flips[node.operator] : node.operator;
            const { value } = other;
            const high = operator === "<" ? Math.ceil(value) - 1 : operator === "<=" ? Math.floor(value) : null;
            const low = operator === ">" ? Math.floor(value) + 1 : operator === ">=" ? Math.ceil(value) : null;
            if (high !== null) upper.set(own.local, Math.min(upper.get(own.local) ?? Infinity, high));
            if (low !== null) lower.set(own.local, Math.max(lower.get(own.local) ?? -Infinity, low));
        };
        visit(test);
        const ranges = new Map<number, readonly [number, number]>();
        for (const [local, high] of upper) {
            const low = lower.get(local);
            if (low !== undefined) ranges.set(local, [low, high]);
        }
        return ranges;
    };
    /** In the arm of an `if` whose test bounds them, the least and greatest integer of each local whole when finite. */
    const guardedRanges = new Map<number, readonly [number, number]>();
    /** Runs `arm` knowing what `test` proves of the locals it bounds. */
    const withFacts = (test: Expression, arm: () => void): void => {
        const outer = new Map(guarded);
        const outerRanges = new Map(guardedRanges);
        for (const [local, bound] of factsOf(test)) if (!integralLocals[local] && bound < 2 ** 53) guarded.set(local, Math.min(bound, guarded.get(local) ?? Infinity));
        for (const [local, [low, high]] of rangesOf(test)) {
            const [outerLow, outerHigh] = guardedRanges.get(local) ?? [-Infinity, Infinity];
            guardedRanges.set(local, [Math.max(low, outerLow), Math.min(high, outerHigh)]);
        }
        arm();
        guarded.clear();
        for (const [local, bound] of outer) guarded.set(local, bound);
        guardedRanges.clear();
        for (const [local, range] of outerRanges) guardedRanges.set(local, range);
    };
    /**
     * The least and greatest an integer value can be, or null where that isn't known: integer literals, columns' declared
     * ranges, locals an enclosing test bounds, and sums, differences, products and negations of those.
     */
    const rangeOf = (expression: Expression): readonly [number, number] | null => {
        switch (expression.kind) {
            case "number": return Number.isInteger(expression.value) ? [expression.value, expression.value] : null;
            case "column": {
                const { range } = columns[expression.column];
                return range !== undefined && integerKind(expression) !== null ? range : null;
            }
            case "local": return guardedRanges.get(expression.local) ?? null;
            case "unary": {
                const operand = expression.operator === "-" || expression.operator === "+" ? rangeOf(expression.operand) : null;
                return operand === null ? null : expression.operator === "-" ? [-operand[1], -operand[0]] : operand;
            }
            case "binary": {
                const left = rangeOf(expression.left);
                const right = rangeOf(expression.right);
                if (left === null || right === null) return null;
                const [a, b] = left;
                const [c, d] = right;
                switch (expression.operator) {
                    case "+": return [a + c, b + d];
                    case "-": return [a - d, b - c];
                    case "*": {
                        const products = [a * c, a * d, b * c, b * d];
                        return [Math.min(...products), Math.max(...products)];
                    }
                    default: return null;
                }
            }
            default: return null;
        }
    };
    /** Locals never assigned -0, at the fixed point: true until something that may be -0 is assigned. */
    const signedZeroFree = new Array<boolean>(program.locals).fill(true);
    /** Locals never assigned a negative value or -0, at the fixed point. */
    const nonNegativeLocals = new Array<boolean>(program.locals).fill(true);
    /**
     * Whether a value is never negative nor -0, NaN being neither: unsigned kinds, booleans, literals from +0; sums,
     * products and remainders of those, a remainder taking its dividend's sign; the greatest of values one of which is,
     * the least of values all of which are, an absolute value, and either arm of a conditional that is.
     */
    const nonNegative = (expression: Expression): boolean => {
        switch (expression.kind) {
            case "number": return expression.value >= 0 && !Object.is(expression.value, -0);
            case "boolean": return true;
            case "column": if ((columns[expression.column].range?.[0] ?? -1) >= 0 && integerKind(expression) !== null) return true; break;
            case "local": return nonNegativeLocals[expression.local];
            case "binary":
                if (expression.operator === "+" || expression.operator === "*") return nonNegative(expression.left) && nonNegative(expression.right);
                if (expression.operator === "%") return nonNegative(expression.left);
                break;
            case "math":
                if (expression.name === "max") return expression.arguments.some(nonNegative);
                if (expression.name === "min") return expression.arguments.length > 0 && expression.arguments.every(nonNegative);
                if (expression.name === "abs") return true;
                break;
            case "conditional": return nonNegative(expression.consequent) && nonNegative(expression.alternate);
            default: break;
        }
        return integerKind(expression) === "u32" || typeOf(expression) === "boolean";
    };
    for (let changed = true; changed;) {
        changed = false;
        for (const [index, values] of assignedValues) {
            if (nonNegativeLocals[index] && !values.every(nonNegative)) {
                nonNegativeLocals[index] = false;
                changed = true;
            }
        }
    }
    /**
     * Whether a value is never -0: integer kinds and booleans; a literal but -0; a sum with a term that isn't, and a
     * difference whose minuend isn't, as only -0 + -0 and -0 - 0 give -0; the least or greatest of values that aren't;
     * either arm of a conditional that isn't; and any value never negative. Other negations, products and remainders may be.
     */
    const neverNegativeZero = (expression: Expression): boolean => {
        if (nonNegative(expression)) return true;
        switch (expression.kind) {
            case "number": return !Object.is(expression.value, -0);
            case "boolean": return true;
            case "local": return signedZeroFree[expression.local];
            case "binary":
                if (expression.operator === "+") return neverNegativeZero(expression.left) || neverNegativeZero(expression.right);
                if (expression.operator === "-") return neverNegativeZero(expression.left);
                break;
            case "math":
                if (expression.name === "min" || expression.name === "max") return expression.arguments.every(neverNegativeZero);
                break;
            case "conditional": return neverNegativeZero(expression.consequent) && neverNegativeZero(expression.alternate);
            default: break;
        }
        return integerKind(expression) !== null || typeOf(expression) === "boolean";
    };
    for (let changed = true; changed;) {
        changed = false;
        for (const [index, values] of assignedValues) {
            if (signedZeroFree[index] && !values.every(neverNegativeZero)) {
                signedZeroFree[index] = false;
                changed = true;
            }
        }
    }
    for (const accumulator of accumulators) signedZeroFree[accumulator] = false;
    /**
     * Locals kept in i64: numbers every assignment gives an exact integer that's never -0 and that no 32-bit kind
     * holds, so arithmetic and comparisons on them stay in integers, converted to f64 only where read as a number.
     */
    // An integral local never -0 and within i32 is an i32: its value is its ToInt32.
    for (let k = 0; k < program.locals; k++) {
        if (integralLocals[k] && signedZeroFree[k] && integerLocal(k) === null && localTypes[k] === "number" && assignedValues.has(k) && localBounds[k] < 2 ** 31) integerLocals[k] = "i32";
    }
    const wideLocals = Array.from({ length: program.locals }, (_, k) =>
        integralLocals[k] && signedZeroFree[k] && integerLocal(k) === null && localTypes[k] === "number" && assignedValues.has(k));
    /** Locals only ever assigned booleans, kept as i32 0 or 1. */
    const booleanLocals = Array.from({ length: program.locals }, (_, k) => localTypes[k] === "boolean" && !accumulators.includes(k));
    /** Leaves the value to assign a local in its local's type. */
    const emitAssigned = (index: number, value: Expression): void => {
        if (wideLocals[index]) emitInteger64(value);
        else if (booleanLocals[index]) emitCondition(value);
        else if (integerLocal(index) === null) emit(value);
        else emitInteger(value);
    };

    // Parameters: start, end, tick, lastRun, column addresses, filter row, chunk and block tick addresses, scalars, and with reductions the partials address.
    const columnParameter = (column: number): number => 4 + column;
    const filterRowParameter = (filter: number): number => 4 + columns.length + filter;
    const filterChunkParameter = (filter: number): number => 4 + columns.length + filters + filter;
    const filterBlockParameter = (filter: number): number => 4 + columns.length + 2 * filters + filter;
    /** Parameters before the lookups': the fixed four, the columns' and the filters'. */
    const beforeLookups = 4 + columns.length + 3 * filters;
    /**
     * With lookups: the entity table (archetype, row and generation addresses, then its length), then each lookup's
     * directory address and record count, all as f64 so workers pass them like scalars.
     */
    const lookupParameters = lookups.length === 0 ? 0 : 4 + 2 * lookups.length + (watching ? 1 : 0);
    const lookupParameter = (index: number): number => beforeLookups + index;
    /** For `up`: the rows' and their parents' rows' addresses, whether there's a parent, then each parent column's address. */
    const upMode = program.up === true;
    // Its runner passes an `up` kernel only the rows that pass, and the filter loops step the row, not its list slot.
    if (upMode && filters > 0) throw new Error("A WASM kernel reading `up` takes no change filters: its runner lists only the rows that pass.");
    const upParameters = upMode ? 3 + upColumns.length : 0;
    /** Each lookup through an index's parameters, after the lookup parameters: `indexParameterCount` of them, as f64. */
    const indexOffsets: number[] = [];
    let indexParameters = 0;
    for (let lookup = 0; lookup < lookups.length; lookup++) {
        indexOffsets.push(indexParameters);
        const index = indexLookups[lookup];
        if (index !== null && index !== undefined) indexParameters += indexParameterCount(index);
    }
    const indexParameter = (lookup: number, index: number): number => beforeLookups + lookupParameters + indexOffsets[lookup] + index;
    const upParameter = (index: number): number => beforeLookups + lookupParameters + indexParameters + index;
    const scalarParameter = (index: number): number => beforeLookups + lookupParameters + indexParameters + upParameters + index;
    /** i32 locals set on entry: the run's tick as stored, and `lastRun`'s threshold (`newerThreshold`). */
    let tickLocal = 0;
    let newerLocal = 0;
    const code: number[] = [];
    const extraLocals: number[] = [];
    /**
     * Values the same for every row that call an import, by the expression: each computed once per call, before the
     * rows, into the local it maps to. They're pure, so computing one a branch skips changes nothing.
     */
    const hoisted = new Map<Expression, number>();
    let localBase = 0;
    /** While the interleaved loop runs a group's statements one row at a time: that row's lane, its rows past the group's first. */
    let lane: number | null = null;
    /** In the interleaved loop, by lane past the first, the local holding each program local in that lane's row; -1 for one held as a vector. */
    let laneLocals: readonly (readonly number[])[] = [];
    /** In the interleaved loop, by program local, the v128 local holding its value in the group's four rows, or -1. */
    let vectorLocals: readonly number[] = [];
    /** In the interleaved loop, the program locals held as f32 lanes: numbers every assignment gives an f32 exactly. */
    let floatLocals: readonly boolean[] = [];
    /**
     * While the interleaved loop is generated: the vectors the same in every group, by what they hold, each computed once
     * into its local by `code` inserted at `at`, before the groups.
     */
    let invariants: { readonly at: number; readonly code: number[]; readonly vectors: Map<string, number> } | null = null;
    /** Leaves a vector the same in every row, which `emitVector` computes: in the interleaved loop, once, before its groups. */
    const invariantVector = (key: string, emitVector: () => void): void => {
        if (invariants === null) return emitVector();
        let local = invariants.vectors.get(key);
        if (local === undefined) {
            const start = code.length;
            emitVector();
            local = scratch(v128Type);
            invariants.code.push(...code.splice(start), op.localSet, ...unsigned(local));
            invariants.vectors.set(key, local);
        }
        code.push(op.localGet, ...unsigned(local));
    };
    const local = (index: number): number => lane === null || lane === 0 ? localBase + index : laneLocals[lane - 1][index];
    const scratch = (type: number): number => {
        extraLocals.push(type);
        return localBase + program.locals + extraLocals.length - 1;
    };
    let rowLocal = 0;
    /** For `up`: the current row's parent row. */
    let parentLocal = 0;
    /** By column, an i32 local holding its element's address in the current row, while a row's statements run as scalars. */
    const rowAddresses = new Map<number, number>();
    /**
     * By column, the local holding its value in the current row while a branch-free `if` runs: loaded once before it,
     * read and selected into by its arms, and stored once after it.
     */
    const registers = new Map<number, number>();
    /** A column's register type: f32, f64, or i32 for integers and booleans. */
    const registerType = (view: View): number => view === "f32" ? f32Type : view === "f64" ? f64Type : i32Type;
    /**
     * By column, the v128 local holding its four rows' values while an interleaved group runs: the 32-bit integer
     * leaves a component holds within 16 bytes, loaded once a row and transposed.
     */
    const vectorRegisters = new Map<number, number>();
    /** The columns of the interleaved group's spans, whose registers are stored back at the group's end. */
    const spanned = new Set<number>();
    /** Leaves a local's value in its own type: in a lane of the interleaved loop, its value in that lane's row. */
    const getLocal = (index: number): void => {
        const vector = lane === null ? -1 : vectorLocals[index] ?? -1;
        if (vector < 0) {
            code.push(op.localGet, ...unsigned(local(index)));
            return;
        }
        if (floatLocals[index] === true) {
            code.push(op.localGet, ...unsigned(vector), ...simd(vop.f32ExtractLane), lane ?? 0, op.f64PromoteF32);
            return;
        }
        // A boolean's vector holds lane masks, of which a lane's 1 or 0 is the low bit.
        code.push(op.localGet, ...unsigned(vector), ...simd(vop.i32ExtractLane), lane ?? 0);
        if (booleanLocals[index]) code.push(op.i32Const, 1, op.i32And);
    };
    /** A column's offset from its element's address: in a lane of the interleaved loop, from the group's first row's. */
    const columnOffset = (column: number): number => columns[column].offset + (lane ?? 0) * columns[column].stride;
    /** Leaves a column's value at the row from the register holding it, in its register type, if one does. */
    const fromRegister = (column: number): boolean => {
        const register = registers.get(column);
        if (register !== undefined) {
            code.push(op.localGet, ...unsigned(register));
            return true;
        }
        const vector = lane === null ? undefined : vectorRegisters.get(column);
        if (vector === undefined) return false;
        code.push(op.localGet, ...unsigned(vector), ...simd(columns[column].view === "f32" ? vop.f32ExtractLane : vop.i32ExtractLane), lane ?? 0);
        return true;
    };
    const address = (column: number): void => {
        const own = rowAddresses.get(column);
        if (own !== undefined) {
            code.push(op.localGet, ...unsigned(own));
            return;
        }
        code.push(op.localGet, ...unsigned(columnParameter(column)), op.localGet, ...unsigned(rowLocal), op.i32Const, ...signed(columns[column].stride), op.i32Mul, op.i32Add);
    };
    /** The columns statements read or store to, at the row. */
    const columnsUsed = (statements: readonly Statement[], used: Set<number>): Set<number> => {
        const read = (expression: Expression): void => {
            switch (expression.kind) {
                case "column": used.add(expression.column); return;
                case "unary": read(expression.operand); return;
                case "binary": case "logical": read(expression.left); read(expression.right); return;
                case "conditional": read(expression.test); read(expression.consequent); read(expression.alternate); return;
                case "math": expression.arguments.forEach(read); return;
                case "lane": read(expression.value); return;
                case "resourceElement": read(expression.element); return;
                default: return;
            }
        };
        for (const statement of statements) {
            switch (statement.kind) {
                case "set": read(statement.value); break;
                case "store": used.add(statement.column); read(statement.value); break;
                case "resourceStore": read(statement.element); read(statement.value); break;
                case "stamp": used.add(statement.column); break;
                case "if": read(statement.test); columnsUsed(statement.consequent, used); columnsUsed(statement.alternate, used); break;
                case "block": case "loop": columnsUsed(statement.body, used); break;
                case "branchIf": read(statement.test); break;
                case "find": read(statement.entity); break;
                case "lookupStore": read(statement.value); break;
                case "probe": statement.values.forEach(read); break;
                case "listRow": read(statement.index); break;
                case "intrinsic": statement.operands.forEach(lanes => lanes.forEach(read)); columnsUsed(statement.body, used); break;
                default: break;
            }
        }
        return used;
    };

    /**
     * A remainder of an i32 or a u32 by an integer literal of magnitude 2 and more, as the i32 path computes it: an
     * unsigned one where the dividend is a u32 and the divisor positive, with the multiplier dividing by it.
     */
    const constantRemainder = (expression: Expression): { readonly divisor: number; readonly unsigned: boolean } | null => {
        if (expression.kind !== "binary" || expression.operator !== "%" || expression.right.kind !== "number") return null;
        const { left, right: { value } } = expression;
        if (!Number.isInteger(value) || Math.abs(value) < 2 || Math.abs(value) >= 2 ** 31) return null;
        if (integerKind(left) === "u32" && value > 0) return unsignedMagic(value) === null ? null : { divisor: value, unsigned: true };
        if (!exactInteger(left) || !((integerBound(left) ?? 2 ** 53) < 2 ** 31 || integerKind(left) === "i32")) return null;
        // A remainder takes its dividend's sign, whichever the divisor's.
        return { divisor: Math.abs(value), unsigned: false };
    };
    /** Replaces the i32 on the stack with its remainder by a constant divisor, from a multiply-high, as `rem_s` or `rem_u` gives it. */
    const emitRemainder = ({ divisor, unsigned: isUnsigned }: { readonly divisor: number; readonly unsigned: boolean }): void => {
        const dividend = scratch(i32Type);
        const quotient = scratch(i32Type);
        code.push(op.localTee, ...unsigned(dividend));
        if (isUnsigned) {
            const magic = unsignedMagic(divisor);
            if (magic === null) throw new Error("A remainder by a divisor without a multiplier.");
            code.push(op.i64ExtendI32U, op.i64Const, ...signed64(magic.multiplier), op.i64Mul, op.i64Const, ...signed64(magic.shift), op.i64ShrU, op.i32WrapI64);
        }
        else {
            const { multiplier, shift } = signedMagic(divisor);
            code.push(op.i64ExtendI32S, op.i64Const, ...signed64(multiplier), op.i64Mul, op.i64Const, 32, op.i64ShrS, op.i32WrapI64);
            if (multiplier < 0) code.push(op.localGet, ...unsigned(dividend), op.i32Add);
            if (shift > 0) code.push(op.i32Const, ...signed(shift), op.i32ShrS);
            code.push(op.localGet, ...unsigned(dividend), op.i32Const, 31, op.i32ShrU, op.i32Add);
        }
        code.push(op.localSet, ...unsigned(quotient), op.localGet, ...unsigned(dividend), op.localGet, ...unsigned(quotient), op.i32Const, ...signed(divisor), op.i32Mul, op.i32Sub);
    };

    /** Leaves the JS `ToInt32` of the f64 on the stack as an i32: exact for every finite value; NaN and infinities give 0. */
    const emitToInt32 = (): void => {
        const value = scratch(f64Type);
        code.push(op.localTee, ...unsigned(value));
        code.push(op.localGet, ...unsigned(value), op.f64Const, ...float64(2 ** -32), op.f64Mul, op.f64Trunc, op.f64Const, ...float64(2 ** 32), op.f64Mul, op.f64Sub);
        code.push(...i64TruncSatF64S, op.i32WrapI64);
    };

    /** Leaves an exact integer's value as an i64, its integer operations computed in i64. */
    const emitInteger64 = (expression: Expression): void => {
        const kind = integerKind(expression) ?? null;
        if (!hoisted.has(expression)) {
            if (expression.kind === "local" && wideLocals[expression.local]) {
                getLocal(expression.local);
                return;
            }
            if (kind !== null) {
                emitInteger(expression);
                code.push(kind === "i32" ? op.i64ExtendI32S : op.i64ExtendI32U);
                return;
            }
            if (expression.kind === "number" && Number.isInteger(expression.value)) {
                code.push(op.i64Const, ...signed64(expression.value));
                return;
            }
            const integer = (operand: Expression): boolean => exactInteger(operand) && typeOf(operand) !== "boolean";
            if (expression.kind === "binary" && (expression.operator === "+" || expression.operator === "-" || expression.operator === "*") && integer(expression.left) && integer(expression.right)) {
                emitInteger64(expression.left);
                emitInteger64(expression.right);
                code.push(expression.operator === "+" ? op.i64Add : expression.operator === "-" ? op.i64Sub : op.i64Mul);
                return;
            }
            if (expression.kind === "unary" && expression.operator === "-" && integer(expression.operand)) {
                code.push(op.i64Const, 0);
                emitInteger64(expression.operand);
                code.push(op.i64Sub);
                return;
            }
            // Of integers, the least or greatest is the same whichever of -0 and 0 it is.
            if (expression.kind === "math" && (expression.name === "min" || expression.name === "max") && expression.arguments.length > 0 && expression.arguments.every(integer)) {
                const [first, ...rest] = expression.arguments;
                const result = scratch(i64Type);
                const next = scratch(i64Type);
                emitInteger64(first);
                code.push(op.localSet, ...unsigned(result));
                for (const argument of rest) {
                    emitInteger64(argument);
                    code.push(op.localSet, ...unsigned(next));
                    code.push(op.localGet, ...unsigned(result), op.localGet, ...unsigned(next), op.localGet, ...unsigned(result), op.localGet, ...unsigned(next));
                    code.push(expression.name === "min" ? op.i64LtS : op.i64GtS, op.select, op.localSet, ...unsigned(result));
                }
                code.push(op.localGet, ...unsigned(result));
                return;
            }
            if (expression.kind === "conditional" && integer(expression.consequent) && integer(expression.alternate) && selects(expression)) {
                emitInteger64(expression.consequent);
                emitInteger64(expression.alternate);
                emitCondition(expression.test);
                code.push(op.select);
                return;
            }
        }
        emit(expression);
        code.push(...i64TruncSatF64S);
    };

    /** Whether a bitwise operation leaves its left operand's ToInt32 bits as they are: a shift by 0, an or or xor with 0. */
    const identityOf = (expression: Extract<Expression, { kind: "binary" }>): boolean => {
        const { operator, right } = expression;
        return right.kind === "number" && right.value === 0 && (operator === "<<" || operator === ">>" || operator === ">>>" || operator === "|" || operator === "^");
    };

    /** Converts the f64 on the stack, a value of `kind`, to its i32 bits: exact, since it's an integer of that kind. */
    const emitIntegerOfNumber = (kind: IntegerKind): void => {
        code.push(...(kind === "i32" ? i32TruncSatF64S : truncations.i32TruncSatF64U));
    };

    /** Converts the i32 on the stack, a value of `kind`, to the f64 it is. */
    const emitNumberOfInteger = (kind: IntegerKind): void => {
        code.push(kind === "i32" ? op.f64ConvertI32S : op.f64ConvertI32U);
    };

    /**
     * Leaves the JS `ToInt32` of an expression's value as an i32, computing integer operations in i32 throughout and
     * converting from f64 only what isn't an integer kind.
     */
    const emitInteger = (expression: Expression): void => {
        const kind = integerKind(expression) ?? null;
        const hoistedLocal = hoisted.get(expression);
        if (hoistedLocal !== undefined) {
            code.push(op.localGet, ...unsigned(hoistedLocal));
            if (kind === null) emitToInt32();
            else emitIntegerOfNumber(kind);
            return;
        }
        switch (expression.kind) {
            case "number":
                code.push(op.i32Const, ...signed(expression.value | 0));
                return;
            case "local": {
                const own = integerLocal(expression.local);
                getLocal(expression.local);
                const bound = guarded.get(expression.local);
                if (wideLocals[expression.local]) code.push(op.i32WrapI64);
                // An integer a test proves within i32 truncates exactly.
                else if (own === null && !booleanLocals[expression.local] && bound !== undefined && bound < 2 ** 31) code.push(...i32TruncSatF64S);
                else if (own === null && !booleanLocals[expression.local]) emitToInt32();
                return;
            }
            case "column": {
                const column = columns[expression.column];
                if (integerColumn(column) === null) break;
                if (fromRegister(expression.column)) return;
                address(expression.column);
                code.push(...integerLoad(column.view), ...unsigned(columnOffset(expression.column)));
                return;
            }
            case "unary":
                if (expression.operator === "~") {
                    emitInteger(expression.operand);
                    code.push(op.i32Const, ...signed(-1), op.i32Xor);
                    return;
                }
                if (expression.operator === "+" && kind !== null) {
                    emitInteger(expression.operand);
                    return;
                }
                // An exact integer's negation's ToInt32 is its ToInt32's, negated modulo 2^32, as a wrapped one's is.
                if (expression.operator === "-" && (kind !== null || exactInteger(expression)) && typeOf(expression.operand) !== "boolean") {
                    code.push(op.i32Const, 0);
                    emitInteger(expression.operand);
                    code.push(op.i32Sub);
                    return;
                }
                break;
            case "binary": {
                const { operator, left, right } = expression;
                // A shift by 0, or an or or xor with 0, leaves an integer's bits as they are: `>>> 0` and `| 0` only say its kind.
                if (identityOf(expression)) return emitInteger(left);
                if (operator in bitwise) {
                    emitInteger(left);
                    emitInteger(right);
                    code.push(bitwise[operator as keyof typeof bitwise]);
                    return;
                }
                // An exact sum, difference or product's ToInt32 is its operands' ToInt32s' i32 result, modulo 2^32 as both are.
                if ((operator === "+" || operator === "-" || operator === "*") && exactInteger(expression) && typeOf(left) !== "boolean" && typeOf(right) !== "boolean") {
                    emitInteger(left);
                    emitInteger(right);
                    code.push(operator === "+" ? op.i32Add : operator === "-" ? op.i32Sub : op.i32Mul);
                    return;
                }
                const remainder = constantRemainder(expression);
                if (remainder !== null) {
                    emitInteger(left);
                    emitRemainder(remainder);
                    return;
                }
                // A u32's remainder by a positive literal is never negative, so an unsigned one is exact.
                if (operator === "%" && integerKind(left) === "u32" && right.kind === "number" && Number.isInteger(right.value) && right.value > 0 && right.value < 2 ** 31) {
                    emitInteger(left);
                    code.push(op.i32Const, ...signed(right.value), op.i32RemU);
                    return;
                }
                // A remainder takes the whole dividend: in i32 where it fits, else in i64, exact either way.
                if (operator === "%" && right.kind === "number" && right.value !== 0 && integral(right) && exactInteger(left)) {
                    const bound = integerBound(left) ?? 2 ** 53;
                    if ((bound < 2 ** 31 || integerKind(left) === "i32") && Math.abs(right.value) < 2 ** 31) {
                        emitInteger(left);
                        code.push(op.i32Const, ...signed(right.value), op.i32RemS);
                        return;
                    }
                    emitInteger64(left);
                    code.push(op.i64Const, ...signed(right.value), op.i64RemS, op.i32WrapI64);
                    return;
                }
                break;
            }
            case "math":
                if (expression.name === "imul") {
                    emitInteger(expression.arguments[0] ?? { kind: "number", value: 0 });
                    emitInteger(expression.arguments[1] ?? { kind: "number", value: 0 });
                    code.push(op.i32Mul);
                    return;
                }
                if (expression.name === "clz32") {
                    emitInteger(expression.arguments[0] ?? { kind: "number", value: 0 });
                    code.push(op.i32Clz);
                    return;
                }
                // The least or greatest of integers one 32-bit kind holds is one of them, its own ToInt32.
                if ((expression.name === "min" || expression.name === "max") && expression.arguments.length > 0) {
                    const signed = expression.arguments.every(signedInteger);
                    if (!signed && !expression.arguments.every(unsignedInteger)) break;
                    const [first, ...rest] = expression.arguments;
                    const result = scratch(i32Type);
                    const next = scratch(i32Type);
                    emitInteger(first ?? { kind: "number", value: 0 });
                    code.push(op.localSet, ...unsigned(result));
                    for (const argument of rest) {
                        emitInteger(argument);
                        code.push(op.localSet, ...unsigned(next));
                        code.push(op.localGet, ...unsigned(result), op.localGet, ...unsigned(next), op.localGet, ...unsigned(result), op.localGet, ...unsigned(next));
                        code.push(expression.name === "min" ? (signed ? op.i32LtS : op.i32LtU) : (signed ? op.i32GtS : op.i32GtU), op.select, op.localSet, ...unsigned(result));
                    }
                    code.push(op.localGet, ...unsigned(result));
                    return;
                }
                break;
            case "conditional":
                if (kind === null && !(exactInteger(expression.consequent) && exactInteger(expression.alternate))) break;
                if (selects(expression)) {
                    emitInteger(expression.consequent);
                    emitInteger(expression.alternate);
                    emitCondition(expression.test);
                    code.push(op.select);
                    return;
                }
                emitCondition(expression.test);
                code.push(op.if, i32Type);
                emitInteger(expression.consequent);
                code.push(op.else);
                emitInteger(expression.alternate);
                code.push(op.end);
                return;
            default: break;
        }
        // A boolean's ToInt32 is 1 or 0, as its condition is.
        if (typeOf(expression) === "boolean") {
            emitCondition(expression);
            return;
        }
        // An exact integer's ToInt32 is the low word of its i64.
        if (kind === null && exactInteger(expression)) {
            emitInteger64(expression);
            code.push(op.i32WrapI64);
            return;
        }
        emit(expression);
        if (kind !== null) emitIntegerOfNumber(kind);
        else emitToInt32();
    };

    /** Leaves 1 (i32) if the f64 on the stack is truthy: not 0, -0 or NaN. */
    const emitTruthy = (type: Type): void => {
        if (type === "boolean") {
            code.push(op.f64Const, ...float64(0), op.f64Ne);
            return;
        }
        const value = scratch(f64Type);
        code.push(op.localTee, ...unsigned(value), op.f64Const, ...float64(0), op.f64Ne, op.localGet, ...unsigned(value), op.localGet, ...unsigned(value), op.f64Eq, op.i32And);
    };

    const emitCall = (functionName: string): void => {
        code.push(op.call, ...unsigned(importOf(functionName)));
    };

    /**
     * Leaves 1 (i32) if an expression's value is truthy: comparisons as the i32 they compute, `!` as its negation, and
     * `&&` and `||` of cheap operands without a branch, since both are pure.
     */
    const emitCondition = (expression: Expression): void => {
        if (expression.kind === "local" && booleanLocals[expression.local]) {
            getLocal(expression.local);
            return;
        }
        if (expression.kind === "column" && columns[expression.column].boolean && columns[expression.column].view === "u8") {
            const register = registers.get(expression.column);
            if (register !== undefined) {
                code.push(op.localGet, ...unsigned(register), op.i32Const, 0, op.i32Ne);
                return;
            }
            address(expression.column);
            code.push(op.i32Load8u, 0, ...unsigned(columnOffset(expression.column)), op.i32Const, 0, op.i32Ne);
            return;
        }
        if (!hoisted.has(expression)) {
            if (expression.kind === "binary" && expression.operator in comparisons) {
                const leftType = typeOf(expression.left);
                const rightType = typeOf(expression.right);
                const strict = expression.operator === "===" || expression.operator === "!==";
                // Exact integers compare as integers: as i32s when both are signed or both unsigned 32-bit, else as i64s.
                if (leftType === "number" && rightType === "number" && exactInteger(expression.left) && exactInteger(expression.right)) {
                    // `comparisons` and the integer tables have the same operators.
                    const operator = expression.operator as keyof typeof integerComparisons;
                    if (signedInteger(expression.left) && signedInteger(expression.right)) {
                        emitInteger(expression.left);
                        emitInteger(expression.right);
                        code.push(integerComparisons[operator]);
                    }
                    else if (unsignedInteger(expression.left) && unsignedInteger(expression.right)) {
                        emitInteger(expression.left);
                        emitInteger(expression.right);
                        code.push(unsignedComparisons[operator]);
                    }
                    else {
                        emitInteger64(expression.left);
                        emitInteger64(expression.right);
                        code.push(integer64Comparisons[operator]);
                    }
                    return;
                }
                if (!strict || (leftType === rightType && leftType !== "mixed")) {
                    const f32 = comparesF32(expression);
                    (f32 ? emitF32 : emit)(expression.left);
                    (f32 ? emitF32 : emit)(expression.right);
                    code.push(comparisons[expression.operator as keyof typeof comparisons]);
                    return;
                }
            }
            if (expression.kind === "unary" && expression.operator === "!") {
                emitCondition(expression.operand);
                code.push(op.i32Eqz);
                return;
            }
            if (expression.kind === "logical" && cheap(expression.right)) {
                emitCondition(expression.left);
                emitCondition(expression.right);
                code.push(expression.operator === "&&" ? op.i32And : op.i32Or);
                return;
            }
        }
        emit(expression);
        emitTruthy(typeOf(expression));
    };

    /** Whether a value is an integer an i32 holds, `-0` its 0. */
    const signedInteger = (expression: Expression): boolean => {
        const bound = integerBound(expression);
        const kind = integerKind(expression);
        return bound !== null && (bound < 2 ** 31 || kind === "i32") && kind !== "u32";
    };

    /** Whether a value is an integer a u32 holds: of that kind, or a literal from 0 below 2^32. */
    const unsignedInteger = (expression: Expression): boolean =>
        integerKind(expression) === "u32" || (expression.kind === "number" && Number.isInteger(expression.value) && expression.value >= 0 && expression.value < 2 ** 32);

    /** Whether a conditional's arms are cheap enough to compute both and `select`, rather than branch. */
    const selects = (expression: Extract<Expression, { kind: "conditional" }>): boolean => cheap(expression.consequent) && cheap(expression.alternate);

    const emit = (expression: Expression): void => {
        const hoistedLocal = hoisted.get(expression);
        if (hoistedLocal !== undefined) {
            code.push(op.localGet, ...unsigned(hoistedLocal));
            return;
        }
        switch (expression.kind) {
            case "number": code.push(op.f64Const, ...float64(expression.value)); return;
            case "boolean": code.push(op.f64Const, ...float64(expression.value ? 1 : 0)); return;
            case "local": {
                getLocal(expression.local);
                const own = integerLocal(expression.local);
                if (wideLocals[expression.local]) code.push(op.f64ConvertI64S);
                else if (booleanLocals[expression.local]) code.push(op.f64ConvertI32U);
                else if (own !== null) emitNumberOfInteger(own);
                return;
            }
            case "resource": case "args": case "shared": {
                code.push(op.localGet, ...unsigned(scalarParameter(scalarOf(scalarOfExpression(expression)))));
                return;
            }
            case "upFound": code.push(op.localGet, ...unsigned(upParameter(2)), op.f64ConvertI32U); return;
            case "upLeaf": case "column": {
                const { view, boolean } = expression.kind === "upLeaf" ? upColumns[expression.column] : columns[expression.column];
                const offset = expression.kind === "upLeaf" ? upColumns[expression.column].offset : columnOffset(expression.column);
                if (expression.kind === "column" && fromRegister(expression.column)) {
                    if (boolean) code.push(op.i32Const, 0, op.i32Ne, op.f64ConvertI32U);
                    else code.push(...view === "f32" ? [op.f64PromoteF32] : view === "f64" ? [] : isSigned(view) ? [op.f64ConvertI32S] : [op.f64ConvertI32U]);
                    return;
                }
                if (expression.kind === "upLeaf") {
                    code.push(op.localGet, ...unsigned(upParameter(3 + expression.column)), op.localGet, ...unsigned(parentLocal), op.i32Const, ...signed(upColumns[expression.column].stride), op.i32Mul, op.i32Add);
                }
                else address(expression.column);
                const memory = (align: number): number[] => [align, ...unsigned(offset)];
                if (boolean) {
                    const [load, align] = integerLoad(view);
                    code.push(load, ...memory(align), op.i32Const, 0, 0x47 /* i32.ne */, op.f64ConvertI32U);
                    return;
                }
                switch (view) {
                    case "f32": code.push(op.f32Load, ...memory(2), op.f64PromoteF32); return;
                    case "f64": code.push(op.f64Load, ...memory(3)); return;
                    default: {
                        const [load, align] = integerLoad(view);
                        code.push(load, ...memory(align), isSigned(view) ? op.f64ConvertI32S : op.f64ConvertI32U);
                        return;
                    }
                }
            }
            case "unary":
                if (expression.operator === "~") {
                    emitInteger(expression);
                    code.push(op.f64ConvertI32S);
                    return;
                }
                // A negation at storage precision wraps, as its integer does.
                if (expression.operator === "-" && (wrappedKind(expression) ?? null) !== null) {
                    emitInteger(expression);
                    code.push(op.f64ConvertI32S);
                    return;
                }
                emit(expression.operand);
                if (expression.operator === "-") code.push(op.f64Neg);
                else if (expression.operator === "!") {
                    emitTruthy(typeOf(expression.operand));
                    code.push(op.i32Eqz, op.f64ConvertI32U);
                }
                return;
            case "binary": return emitBinary(expression);
            case "logical": {
                const type = typeOf(expression.left);
                const value = scratch(f64Type);
                emit(expression.left);
                code.push(op.localTee, ...unsigned(value));
                emitTruthy(type);
                code.push(op.if, f64Type);
                if (expression.operator === "&&") emit(expression.right);
                else code.push(op.localGet, ...unsigned(value));
                code.push(op.else);
                if (expression.operator === "&&") code.push(op.localGet, ...unsigned(value));
                else emit(expression.right);
                code.push(op.end);
                return;
            }
            case "conditional":
                if (selects(expression)) {
                    emit(expression.consequent);
                    emit(expression.alternate);
                    emitCondition(expression.test);
                    code.push(op.select);
                    return;
                }
                emitCondition(expression.test);
                code.push(op.if, f64Type);
                emit(expression.consequent);
                code.push(op.else);
                emit(expression.alternate);
                code.push(op.end);
                return;
            case "math": return emitMath(expression.name, expression.arguments);
            case "found":
                code.push(op.localGet, ...unsigned(handleLocal(expression.handle, "found")), op.f64ConvertI32U);
                return;
            case "resourceElement": return emitResourceElement(expression.index, expression.element);
            case "lookupLeaf": return emitLookupLeaf(expression.handle, expression.read, expression.path);
            case "lookupHas": return emitLookupHas(expression.handle, expression.read);
            case "lookupTruthy": return emitLookupTruthy(expression.handle, expression.read);
            case "listLength": return emitListLength(expression.handle);
            case "listChanged": return emitListChanged(expression.handle);
            case "rowLeaf": return emitRowLeaf(expression.handle, expression.leaf);
            case "rowEntity": return emitRowEntity(expression.handle);
        }
    };

    const emitMath = (functionName: string, parameters: readonly Expression[]): void => {
        if (!native.has(functionName)) {
            // Imported functions take two f64s; unary ones ignore the second.
            if (parameters.length > 2) throw unsupported(`it calls Math.${functionName} with more than two arguments, and WASM imports it taking two`);
            for (const parameter of parameters) emit(parameter);
            for (let i = parameters.length; i < 2; i++) code.push(op.f64Const, ...float64(NaN));
            emitCall(functionName);
            return;
        }
        switch (functionName) {
            case "min": case "max": {
                if (parameters.length === 0) {
                    code.push(op.f64Const, ...float64(functionName === "min" ? Infinity : -Infinity));
                    return;
                }
                emit(parameters[0]);
                // JS converts every argument, so `Math.max(x)` is `+x`.
                for (const parameter of parameters.slice(1)) {
                    emit(parameter);
                    code.push(functionName === "min" ? op.f64Min : op.f64Max);
                }
                return;
            }
            case "imul":
                emitInteger({ kind: "math", name: "imul", arguments: parameters });
                code.push(op.f64ConvertI32S);
                return;
            case "clz32":
                emitInteger({ kind: "math", name: "clz32", arguments: parameters });
                code.push(op.f64ConvertI32U);
                return;
            case "fround":
                emit(parameters[0] ?? { kind: "number", value: NaN });
                code.push(op.f32DemoteF64, op.f64PromoteF32);
                return;
            default: {
                emit(parameters[0] ?? { kind: "number", value: NaN });
                const unary = { abs: op.f64Abs, sqrt: op.f64Sqrt, floor: op.f64Floor, ceil: op.f64Ceil, trunc: op.f64Trunc }[functionName];
                if (unary === undefined) throw unsupported(`it calls Math.${functionName}, which WASM has no instruction for`);
                code.push(unary);
            }
        }
    };

    const comparisons = { "<": op.f64Lt, ">": op.f64Gt, "<=": op.f64Le, ">=": op.f64Ge, "==": op.f64Eq, "!=": op.f64Ne, "===": op.f64Eq, "!==": op.f64Ne } as const;
    const arithmetic = { "+": op.f64Add, "-": op.f64Sub, "*": op.f64Mul, "/": op.f64Div } as const;

    const emitBinary = (expression: Extract<Expression, { kind: "binary" }>): void => {
        const { operator, left, right } = expression;
        // At storage precision, 32-bit integers' arithmetic wraps as they do.
        const wrapped = wrappedKind(expression) ?? null;
        if (wrapped !== null) {
            emitInteger(expression);
            code.push(wrapped === "i32" ? op.f64ConvertI32S : op.f64ConvertI32U);
            return;
        }
        if (operator === "===" || operator === "!==") {
            const leftType = typeOf(left);
            const rightType = typeOf(right);
            if (leftType === "mixed" || rightType === "mixed") throw unsupported("it compares with === or !== a value that may be a boolean or a number");
            // A boolean never strictly equals a number. Operands are pure, so they needn't be evaluated.
            if (leftType !== rightType) {
                code.push(op.f64Const, ...float64(operator === "===" ? 0 : 1));
                return;
            }
        }
        if (operator in comparisons && typeOf(left) === "number" && typeOf(right) === "number" && exactInteger(left) && exactInteger(right)) {
            emitCondition(expression);
            code.push(op.f64ConvertI32U);
            return;
        }
        // A u32 by a positive literal: never negative, so an unsigned i32 remainder is exact.
        if (operator === "%" && integerKind(left) === "u32" && right.kind === "number" && Number.isInteger(right.value) && right.value > 0 && right.value < 2 ** 31) {
            emitInteger(left);
            const remainder = constantRemainder(expression);
            if (remainder?.unsigned === true) emitRemainder(remainder);
            else code.push(op.i32Const, ...signed(right.value), op.i32RemU);
            code.push(op.f64ConvertI32U);
            return;
        }
        // Integers by a nonzero literal: i64 remainder is exact, and copysign gives JS's -0 for a negative dividend.
        if (operator === "%" && exactInteger(left) && right.kind === "number" && right.value !== 0 && integral(right)) {
            const dividend = scratch(f64Type);
            emit(left);
            code.push(op.localTee, ...unsigned(dividend), ...i64TruncSatF64S, op.i64Const, ...signed(right.value), op.i64RemS, op.f64ConvertI64S, op.localGet, ...unsigned(dividend), op.f64Copysign);
            return;
        }
        // Any dividend by a nonzero integer literal: exactly as above while the dividend is an integer below 2^53 in
        // magnitude, which the row checks, and through the import otherwise.
        if (operator === "%" && right.kind === "number" && right.value !== 0 && integral(right)) {
            const dividend = scratch(f64Type);
            emit(left);
            code.push(op.localTee, ...unsigned(dividend), op.f64Trunc, op.localGet, ...unsigned(dividend), op.f64Eq);
            code.push(op.localGet, ...unsigned(dividend), op.f64Abs, op.f64Const, ...float64(2 ** 53), op.f64Lt, op.i32And);
            code.push(op.if, f64Type, op.localGet, ...unsigned(dividend), ...i64TruncSatF64S, op.i64Const, ...signed(right.value), op.i64RemS, op.f64ConvertI64S, op.localGet, ...unsigned(dividend), op.f64Copysign);
            code.push(op.else, op.localGet, ...unsigned(dividend), op.f64Const, ...float64(right.value));
            emitCall("remainder");
            code.push(op.end);
            return;
        }
        if (operator === "%" || operator === "**") {
            emit(left);
            emit(right);
            emitCall(operator === "%" ? "remainder" : "power");
            return;
        }
        if (operator in bitwise) {
            emitInteger(expression);
            code.push(operator === ">>>" ? op.f64ConvertI32U : op.f64ConvertI32S);
            return;
        }
        if (operator in arithmetic && f32Step(expression)) {
            emitF32Value(expression);
            code.push(op.f64PromoteF32);
            return;
        }
        if (operator in comparisons && comparesF32(expression)) {
            emitF32(left);
            emitF32(right);
            code.push(comparisons[operator as keyof typeof comparisons], op.f64ConvertI32U);
            return;
        }
        emit(left);
        emit(right);
        if (operator in arithmetic) {
            code.push(arithmetic[operator as keyof typeof arithmetic]);
            return;
        }
        code.push(comparisons[operator as keyof typeof comparisons], op.f64ConvertI32U);
    };

    /** Each local assigned once, by its value. */
    const singleValues = new Map<number, Expression>();
    {
        const counts = new Map<number, number>();
        const visit = (statements: readonly Statement[]): void => {
            for (const statement of statements) {
                if (statement.kind === "set") {
                    counts.set(statement.local, (counts.get(statement.local) ?? 0) + 1);
                    singleValues.set(statement.local, statement.value);
                }
                else if (statement.kind === "if") { visit(statement.consequent); visit(statement.alternate); }
                else if (statement.kind === "block" || statement.kind === "loop") visit(statement.body);
            }
        };
        visit(program.body);
        for (const [local, count] of counts) if (count !== 1) singleValues.delete(local);
    }
    /**
     * Whether a value is an operand of f32 arithmetic at storage precision, as f32 lanes compute: an f32, a number the
     * same for every row, which converts to f32, a local assigned one once, or such arithmetic's result.
     */
    const f32Operand = (expression: Expression, depth = 0): boolean => {
        if (depth > 64) return false;
        switch (expression.kind) {
            case "number": return true;
            case "resource": case "args": case "shared": return typeOf(expression) === "number";
            case "local": {
                const value = singleValues.get(expression.local);
                return floatExact(expression) || (value !== undefined && f32Operand(value, depth + 1));
            }
            case "unary": return (expression.operator === "-" || expression.operator === "+") && f32Operand(expression.operand, depth + 1);
            case "binary": return floatExact(expression) || f32Step(expression, depth + 1);
            default: return floatExact(expression);
        }
    };
    /**
     * Whether arithmetic computes in f32, rounding its result, as f32 lanes do: at storage precision, with float fields
     * stored as f32, on f32 operands, every row alike, whether it runs in lanes or one row at a time.
     */
    const f32Step = (expression: Extract<Expression, { kind: "binary" }>, depth = 0): boolean =>
        storagePrecision && !wide && expression.operator in arithmetic && wrappedKind(expression) == null
        && f32Operand(expression.left, depth) && f32Operand(expression.right, depth);
    /** Whether a comparison is of a row's f32 values, which compare as f32s, as f32 lanes compare them. */
    const comparesF32 = ({ left, right }: Extract<Expression, { kind: "binary" }>): boolean =>
        storagePrecision && !wide && !(rowIndependent(left) && rowIndependent(right))
        && typeOf(left) === "number" && typeOf(right) === "number" && f32Operand(left) && f32Operand(right);
    const f32Arithmetic = { "+": op.f32Add, "-": op.f32Sub, "*": op.f32Mul, "/": op.f32Div } as const;
    /** By scalar parameter, the f32 local it's converted into once a call, for f32 arithmetic; and where that goes. */
    const f32Scalars = new Map<number, { readonly parameter: number; readonly local: number }>();
    let f32ScalarsAt = 0;
    /**
     * A value as an f32: f32 arithmetic in f32 instructions, an f32 field loaded as one, a literal as its f32; anything
     * else computed as an f64 and converted.
     */
    const emitF32Value = (expression: Expression): void => {
        if (!hoisted.has(expression)) {
            if (expression.kind === "binary" && expression.operator in f32Arithmetic && f32Step(expression)) {
                emitF32Value(expression.left);
                emitF32Value(expression.right);
                code.push(f32Arithmetic[expression.operator as keyof typeof f32Arithmetic]);
                return;
            }
            if (expression.kind === "column" && columns[expression.column].view === "f32" && !columns[expression.column].boolean
                && !registers.has(expression.column) && (lane === null || !vectorRegisters.has(expression.column))) {
                address(expression.column);
                code.push(op.f32Load, 2, ...unsigned(columnOffset(expression.column)));
                return;
            }
            if (expression.kind === "number") {
                code.push(op.f32Const, ...float32(expression.value));
                return;
            }
            if ((expression.kind === "resource" || expression.kind === "args" || expression.kind === "shared") && typeOf(expression) === "number") {
                const parameter = scalarParameter(scalarOf(scalarOfExpression(expression)));
                let converted = f32Scalars.get(parameter);
                if (converted === undefined) f32Scalars.set(parameter, converted = { parameter, local: scratch(f32Type) });
                code.push(op.localGet, ...unsigned(converted.local));
                return;
            }
            if (expression.kind === "unary" && expression.operator === "-" && f32Operand(expression.operand)) {
                emitF32Value(expression.operand);
                code.push(op.f32Neg);
                return;
            }
        }
        emit(expression);
        code.push(op.f32DemoteF64);
    };
    /** An f32 operand, converted to f32 where it isn't one already. */
    const emitF32 = (expression: Expression): void => {
        emit(expression);
        if (!floatExact(expression)) code.push(op.f32DemoteF64, op.f64PromoteF32);
    };

    // ---- Typed array resources, read and written in place at their elements. ----

    /** Each typed array's loads and stores by its elements' type, with their alignment's log2. */
    const elementAccess: { readonly [N in keyof TypedArrays]: { readonly load: number; readonly store: number; readonly align: number } } = {
        Int8Array: { load: op.i32Load8s, store: op.i32Store8, align: 0 },
        Uint8Array: { load: op.i32Load8u, store: op.i32Store8, align: 0 },
        Uint8ClampedArray: { load: op.i32Load8u, store: op.i32Store8, align: 0 },
        Int16Array: { load: op.i32Load16s, store: op.i32Store16, align: 1 },
        Uint16Array: { load: op.i32Load16u, store: op.i32Store16, align: 1 },
        Int32Array: { load: op.i32Load, store: op.i32Store, align: 2 },
        Uint32Array: { load: op.i32Load, store: op.i32Store, align: 2 },
        Float32Array: { load: op.f32Load, store: op.f32Store, align: 2 },
        Float64Array: { load: op.f64Load, store: op.f64Store, align: 3 },
    };
    const arrayOf = (resource: number): keyof TypedArrays => {
        const array = arrays(resource);
        if (array === null) throw unsupported("it indexes a resource that isn't a typed array at runtime");
        return array.name;
    };
    /** Whether an element is always one of a typed array resource's indexes, by its range. */
    const alwaysWithin = (resource: number, element: Expression): boolean => {
        const range = rangeOf(element);
        return range !== null && range[0] >= 0 && range[1] < (arrays(resource)?.length ?? 0);
    };
    /** By typed array resource and field, the i32 local its scalar is converted into once a call, before the rows. */
    const arrayLocals = new Map<string, number>();
    /** Leaves, as an i32, a typed array resource's `byteOffset` in memory or its `length`, from the scalar of its in-place view. */
    const arrayParameter = (resource: number, field: "byteOffset" | "length"): void => {
        const converted = arrayLocals.get(`${resource} ${field}`);
        if (converted !== undefined) return void code.push(op.localGet, ...unsigned(converted));
        code.push(op.localGet, ...unsigned(scalarParameter(scalarOf({ source: "resource", index: resource, path: [field] }))), ...truncations.i32TruncSatF64U);
    };
    /** Converts each typed array resource's address and length the program indexes, once, into its local. */
    const convertArrayParameters = (): void => {
        arrayLocals.clear();
        const resources = new Set<number>();
        const visit = (expression: Expression): void => {
            if (expression.kind === "resourceElement") resources.add(expression.index);
            switch (expression.kind) {
                case "unary": return visit(expression.operand);
                case "binary": case "logical": visit(expression.left); visit(expression.right); return;
                case "conditional": visit(expression.test); visit(expression.consequent); visit(expression.alternate); return;
                case "math": return expression.arguments.forEach(visit);
                case "resourceElement": return visit(expression.element);
                default: return;
            }
        };
        const walk = (statements: readonly Statement[]): void => {
            for (const statement of statements) {
                switch (statement.kind) {
                    case "set": case "store": visit(statement.value); break;
                    case "resourceStore": resources.add(statement.index); visit(statement.element); visit(statement.value); break;
                    case "if": visit(statement.test); walk(statement.consequent); walk(statement.alternate); break;
                    case "block": case "loop": walk(statement.body); break;
                    case "branchIf": visit(statement.test); break;
                    default: break;
                }
            }
        };
        walk(program.body);
        for (const resource of resources) {
            for (const field of ["byteOffset", "length"] as const) {
                const converted = scratch(i32Type);
                arrayParameter(resource, field);
                code.push(op.localSet, ...unsigned(converted));
                arrayLocals.set(`${resource} ${field}`, converted);
            }
        }
    };
    /**
     * Into i32 locals: whether an element is one of a typed array resource's indexes, an integer from 0 below its
     * length, as -0 is 0's; and its index there, where it isn't 0 to read, or to write the element past the end, which
     * no view holds, so its address is always the array's.
     */
    const elementAt = (resource: number, element: Expression, writing = false): { readonly position: number; readonly within: number } => {
        const position = scratch(i32Type);
        const within = scratch(i32Type);
        if ((signedInteger(element) || unsignedInteger(element)) && alwaysWithin(resource, element)) {
            emitInteger(element);
            code.push(op.localSet, ...unsigned(position), op.i32Const, 1, op.localSet, ...unsigned(within));
            return { position, within };
        }
        if (signedInteger(element) || unsignedInteger(element)) {
            // A negative i32 is past every length, compared unsigned.
            emitInteger(element);
            code.push(op.localTee, ...unsigned(position));
            arrayParameter(resource, "length");
            code.push(op.i32LtU, op.localSet, ...unsigned(within));
        }
        else {
            const value = scratch(f64Type);
            emit(element);
            code.push(op.localTee, ...unsigned(value), op.f64Trunc, op.localGet, ...unsigned(value), op.f64Eq);
            code.push(op.localGet, ...unsigned(value), op.f64Const, ...float64(0), op.f64Ge, op.i32And);
            code.push(op.localGet, ...unsigned(value));
            arrayParameter(resource, "length");
            code.push(op.f64ConvertI32U, op.f64Lt, op.i32And, op.localSet, ...unsigned(within));
            code.push(op.localGet, ...unsigned(value), ...truncations.i32TruncSatF64U, op.localSet, ...unsigned(position));
        }
        code.push(op.localGet, ...unsigned(position));
        if (writing) arrayParameter(resource, "length");
        else code.push(op.i32Const, 0);
        code.push(op.localGet, ...unsigned(within), op.select, op.localSet, ...unsigned(position));
        return { position, within };
    };
    /** Leaves the address of a typed array resource's element at `position`. */
    const arrayElementAddress = (resource: number, position: number): void => {
        const { align } = elementAccess[arrayOf(resource)];
        arrayParameter(resource, "byteOffset");
        code.push(op.localGet, ...unsigned(position));
        if (align > 0) code.push(op.i32Const, align, op.i32Shl);
        code.push(op.i32Add);
    };
    /** Leaves a typed array resource's element as an f64, NaN where it isn't one of its indexes, as `undefined` reads in arithmetic. */
    const emitResourceElement = (resource: number, element: Expression): void => {
        const name = arrayOf(resource);
        const { load, align } = elementAccess[name];
        const { position, within } = elementAt(resource, element);
        arrayElementAddress(resource, position);
        code.push(load, align, 0);
        if (name === "Float32Array") code.push(op.f64PromoteF32);
        else if (name === "Int8Array" || name === "Int16Array" || name === "Int32Array") code.push(op.f64ConvertI32S);
        else if (name !== "Float64Array") code.push(op.f64ConvertI32U);
        code.push(op.f64Const, ...float64(NaN), op.localGet, ...unsigned(within), op.select);
    };
    /**
     * Writes a typed array resource's element where it's one of its indexes, and where `predicate` holds when given,
     * converted as the typed array converts it, without branching: elsewhere it writes the element past the end.
     */
    const storeResourceElement = (resource: number, element: Expression, value: Expression, predicate?: () => void): void => {
        const name = arrayOf(resource);
        const { store: storeOperation, align } = elementAccess[name];
        const { position, within } = elementAt(resource, element, true);
        if (predicate !== undefined) {
            code.push(op.localGet, ...unsigned(position));
            arrayParameter(resource, "length");
            predicate();
            code.push(op.select, op.localSet, ...unsigned(position));
        }
        arrayElementAddress(resource, position);
        if (name === "Float32Array") {
            emit(value);
            code.push(op.f32DemoteF64);
        }
        else if (name === "Float64Array") emit(value);
        else if (name === "Uint8ClampedArray") {
            // Clamped to 0 and 255, rounded half to even; NaN is 0, as the saturating truncation makes it.
            emit(value);
            code.push(op.f64Nearest, op.f64Const, ...float64(0), op.f64Max, op.f64Const, ...float64(255), op.f64Min, ...truncations.i32TruncSatF64U);
        }
        else emitInteger(value);
        code.push(storeOperation, align, 0);
    };

    /** Labels from innermost: program blocks and loops count toward IR depths; `if`s and the row block don't. */
    const labels: ("program" | "if" | "next")[] = [];
    const wasmDepth = (depth: number): number => {
        let seen = -1;
        for (let i = labels.length - 1; i >= 0; i--) {
            if (labels[i] === "program" && ++seen === depth) return labels.length - 1 - i;
        }
        throw unsupported("it branches to a block that isn't there");
    };

    const store = (column: number, value: Expression | "tick"): void => {
        const { view } = columns[column];
        const offset = columnOffset(column);
        address(column);
        const integer = integerView(view);
        if (value === "tick") code.push(op.localGet, ...unsigned(tickLocal));
        else if (integer) emitInteger(value);
        else if (view === "f32") emitF32Value(value);
        else emit(value);
        const memory = (align: number): number[] => [align, ...unsigned(offset)];
        if (view === "f32") code.push(op.f32Store, ...memory(2));
        else if (view === "f64") code.push(op.f64Store, ...memory(3));
        else {
            const [storeOp, align] = integerStore(view);
            code.push(storeOp, ...memory(align));
        }
    };

    /**
     * Chunk and block columns stamped by every row, by the shift from a row to its element: top-level stamps with no
     * `next` before them, in an unfiltered kernel. Their chunks and blocks are stamped once per call, for the whole
     * range, instead of on each row.
     */
    const everyRow = new Map<number, number>();
    // Listed rows needn't be consecutive, so each stamps its own chunk and block.
    if (filters === 0 && !upMode) {
        const ends = (statement: Statement): boolean =>
            statement.kind === "next" || (statement.kind === "if" && (statement.consequent.some(ends) || statement.alternate.some(ends)))
            || ((statement.kind === "block" || statement.kind === "loop") && statement.body.some(ends));
        for (const statement of program.body) {
            if (ends(statement)) break;
            if (statement.kind !== "stamp") continue;
            if (columns[statement.blocks].muted !== true) everyRow.set(statement.blocks, blockShift);
            if (columns[statement.chunks].muted !== true) everyRow.set(statement.chunks, chunkShift);
        }
    }
    /** Stamps every chunk or block from `start`'s to `end - 1`'s, for the chunk and block columns every row stamps. */
    const stampRangeChunks = (): void => {
        for (const [dense, shift] of everyRow) {
            const chunk = scratch(i32Type);
            const last = scratch(i32Type);
            // if (start < end) for (chunk = start >> shift; chunk <= (end - 1) >> shift; chunk++) dense[chunk] = tick
            code.push(op.localGet, 0, op.localGet, 1, op.i32LtS, op.if, 0x40);
            code.push(op.localGet, 0, op.i32Const, ...signed(shift), op.i32ShrU, op.localSet, ...unsigned(chunk));
            code.push(op.localGet, 1, op.i32Const, 1, op.i32Sub, op.i32Const, ...signed(shift), op.i32ShrU, op.localSet, ...unsigned(last));
            code.push(op.loop, 0x40);
            code.push(op.localGet, ...unsigned(columnParameter(dense)), op.localGet, ...unsigned(chunk), op.i32Const, 2, op.i32Shl, op.i32Add, op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0);
            code.push(op.localGet, ...unsigned(chunk), op.i32Const, 1, op.i32Add, op.localTee, ...unsigned(chunk), op.localGet, ...unsigned(last), op.i32LeS, op.brIf, 0);
            code.push(op.end, op.end);
        }
    };

    // ---- Lookups: a find checks the entity table and the lookup's directory record; leaves read through the record. ----

    /** i32 locals holding the lookup parameters, converted once per call. */
    let lookupLocals: number[] = [];
    /** The least stored tick newer than the lookups' `lastRun`. */
    let lookupNewer = 0;
    /**
     * Sets `target` from the `lastRun` f64 on the stack to the stored tick a tick is newer than when their difference is
     * above 0 as an i32: its low 32 bits, or for one below 0, older than every stored tick.
     */
    const newerThreshold = (target: number): void => {
        const since = scratch(f64Type);
        code.push(op.localTee, ...unsigned(since), op.f64Const, ...float64(0), op.f64Lt, op.if, i32Type);
        code.push(op.localGet, ...unsigned(tickLocal), op.i32Const, ...signed(0x7fffffff), op.i32Sub, op.else);
        code.push(op.localGet, ...unsigned(since), ...truncations.i64TruncSatF64U, op.i32WrapI64, op.end, op.localSet, ...unsigned(target));
    };
    const convertLookupParameters = (): void => {
        lookupLocals = [];
        // The `lastRun` lookups watching compare with stays an f64 parameter.
        for (let index = 0; index < lookupParameters - (watching ? 1 : 0); index++) {
            const target = scratch(i32Type);
            code.push(op.localGet, ...unsigned(lookupParameter(index)), ...truncations.i32TruncSatF64U, op.localSet, ...unsigned(target));
            lookupLocals.push(target);
        }
        if (watching) {
            lookupNewer = scratch(i32Type);
            code.push(op.localGet, ...unsigned(lookupParameter(lookupParameters - 1)));
            newerThreshold(lookupNewer);
        }
    };
    /** Each lookup parameter of the entity table is a field's address in the first record; an index steps a record. */
    const entityArchetypes = (): number => lookupLocals[0];
    const entityRows = (): number => lookupLocals[1];
    const entityGenerations = (): number => lookupLocals[2];
    const entityCount = (): number => lookupLocals[3];
    const directory = (lookup: number): number => lookupLocals[4 + 2 * lookup];
    const directoryCount = (lookup: number): number => lookupLocals[5 + 2 * lookup];

    /** Per handle: whether found, the row, and the address of its directory record. */
    const handleLocals = new Map<string, number>();
    const handleLocal = (handle: number, part: "found" | "row" | "record"): number => {
        const key = `${handle}:${part}`;
        let index = handleLocals.get(key);
        if (index === undefined) handleLocals.set(key, index = scratch(i32Type));
        return index;
    };

    const emitFind = (handle: number, lookup: number, entity: Expression): void => {
        const found = handleLocal(handle, "found");
        const row = handleLocal(handle, "row");
        const record = handleLocal(handle, "record");
        const value = scratch(f64Type);
        const wide = scratch(i64Type);
        const generation = scratch(i32Type);
        const general = scratch(f64Type);
        const index = scratch(i32Type);
        const archetype = scratch(i32Type);
        const words = 1 + lookups[lookup].reads + (lookups[lookup].watched ?? 0) + 3 * (lookups[lookup].written?.length ?? 0);
        code.push(op.i32Const, 0, op.localSet, ...unsigned(found));
        // As JS `locate`: the index is ToUint32 of the entity and the generation is floor(entity / 2^32), compared as
        // numbers, so negative, fractional and NaN entities behave exactly as they do there.
        emit(entity);
        code.push(op.localTee, ...unsigned(value));
        // Real entities are non-negative integers: one unsigned i64 gives both parts, which a negative or fractional
        // entity doesn't convert back to. Anything else takes the general path.
        code.push(...truncations.i64TruncSatF64U, op.localTee, ...unsigned(wide), op.f64ConvertI64U, op.localGet, ...unsigned(value), op.f64Eq);
        code.push(op.if, 0x40);
        code.push(op.localGet, ...unsigned(wide), op.i32WrapI64, op.localSet, ...unsigned(index));
        code.push(op.localGet, ...unsigned(wide), op.i64Const, 32, op.i64ShrU, op.i32WrapI64, op.localSet, ...unsigned(generation));
        code.push(op.else);
        code.push(op.localGet, ...unsigned(value));
        emitToInt32();
        code.push(op.localSet, ...unsigned(index));
        // A generation no u32 equals, NaN, negative or past 2^32, names no index: the table is shorter than 2^32 - 1.
        code.push(op.localGet, ...unsigned(value), op.f64Const, ...float64(2 ** -32), op.f64Mul, op.f64Floor, op.localTee, ...unsigned(general));
        code.push(...truncations.i32TruncSatF64U, op.localSet, ...unsigned(generation));
        code.push(op.localGet, ...unsigned(general), op.f64Const, ...float64(0), op.f64Ge, op.localGet, ...unsigned(general), op.f64Const, ...float64(2 ** 32), op.f64Lt, op.i32And, op.i32Eqz);
        code.push(op.if, 0x40, op.i32Const, ...signed(-1), op.localSet, ...unsigned(index), op.end);
        code.push(op.end);
        code.push(op.block, 0x40);
        labels.push("if");
        code.push(op.localGet, ...unsigned(index), op.localGet, ...unsigned(entityCount()), op.i32GeU, op.brIf, 0);
        code.push(op.localGet, ...unsigned(entityGenerations()), op.localGet, ...unsigned(index), op.i32Const, ...signed(entityRecordBytes), op.i32Mul, op.i32Add, op.i32Load, 2, 0);
        code.push(op.localGet, ...unsigned(generation), op.i32Ne, op.brIf, 0);
        code.push(op.localGet, ...unsigned(entityArchetypes()), op.localGet, ...unsigned(index), op.i32Const, ...signed(entityRecordBytes), op.i32Mul, op.i32Add, op.i32Load, 2, 0, op.localTee, ...unsigned(archetype));
        // A negative archetype, none, is past the directory as unsigned.
        code.push(op.localGet, ...unsigned(directoryCount(lookup)), op.i32GeU, op.brIf, 0);
        code.push(op.localGet, ...unsigned(directory(lookup)), op.localGet, ...unsigned(archetype), op.i32Const, ...signed(4 * words), op.i32Mul, op.i32Add, op.localTee, ...unsigned(record));
        code.push(op.i32Load, 2, 0, op.i32Eqz, op.brIf, 0);
        code.push(op.localGet, ...unsigned(entityRows()), op.localGet, ...unsigned(index), op.i32Const, ...signed(entityRecordBytes), op.i32Mul, op.i32Add, op.i32Load, 2, 0, op.localSet, ...unsigned(row));
        code.push(op.i32Const, 1, op.localSet, ...unsigned(found));
        labels.pop();
        code.push(op.end);
    };

    /**
     * A found entity's `changed`: whether a watched component's tick at its row is newer than the lookups' `lastRun`,
     * or one keeps no ticks, as 0 or 1; NaN if nothing was found.
     */
    const emitChanged = (handle: number, lookup: number): void => {
        const { reads, watched = 0 } = lookups[lookup];
        const changed = scratch(i32Type);
        const address = scratch(i32Type);
        code.push(op.localGet, ...unsigned(handleLocal(handle, "found")), op.if, f64Type);
        labels.push("if");
        code.push(op.i32Const, 0, op.localSet, ...unsigned(changed));
        for (let w = 0; w < watched; w++) {
            code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * (1 + reads + w)), op.localTee, ...unsigned(address));
            code.push(op.i32Eqz, op.if, i32Type);
            labels.push("if");
            code.push(op.i32Const, 1);
            code.push(op.else);
            code.push(op.localGet, ...unsigned(address), op.localGet, ...unsigned(handleLocal(handle, "row")), op.i32Const, 2, op.i32Shl, op.i32Add, op.i32Load, 2, 0);
            code.push(op.localGet, ...unsigned(lookupNewer), op.i32Sub, op.i32Const, 0, op.i32GtS);
            code.push(op.end);
            labels.pop();
            code.push(op.localGet, ...unsigned(changed), op.i32Or, op.localSet, ...unsigned(changed));
        }
        code.push(op.localGet, ...unsigned(changed), op.f64ConvertI32U);
        code.push(op.else, op.f64Const, ...float64(NaN), op.end);
        labels.pop();
    };

    const emitLookupLeaf = (handle: number, read: number, path: readonly (number | string)[]): void => {
        const lookup = lookupOfHandle.get(handle);
        if (lookup !== undefined && isChanged(lookup, read)) {
            if (path.length > 0) throw unsupported("it reads a field of a lookup's changed flag");
            emitChanged(handle, lookup);
            return;
        }
        const leaf = lookup === undefined ? null : lookups[lookup].leaf(read, path);
        if (leaf === null) throw unsupported("it reads a value of a lookup that isn't a number or boolean in linear memory");
        const { view, stride, offset, boolean } = leaf;
        code.push(op.localGet, ...unsigned(handleLocal(handle, "found")), op.if, f64Type);
        labels.push("if");
        // The column's address from the record, then the row's element.
        code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * (1 + read)));
        code.push(op.localGet, ...unsigned(handleLocal(handle, "row")), op.i32Const, ...signed(stride), op.i32Mul, op.i32Add);
        const memory = (align: number): number[] => [align, ...unsigned(offset)];
        if (boolean) code.push(integerLoad(view)[0], ...memory(integerLoad(view)[1]), op.i32Const, 0, op.i32Ne, op.f64ConvertI32U);
        else if (view === "f32") code.push(op.f32Load, ...memory(2), op.f64PromoteF32);
        else if (view === "f64") code.push(op.f64Load, ...memory(3));
        else code.push(integerLoad(view)[0], ...memory(integerLoad(view)[1]), isSigned(view) ? op.f64ConvertI32S : op.f64ConvertI32U);
        code.push(op.else, op.f64Const, ...float64(NaN), op.end);
        labels.pop();
    };

    /** Stores `value` at leaf `path` of read `read` of the entity `handle` found, where it found one. */
    const emitLookupStore = (handle: number, read: number, path: readonly (number | string)[], value: Expression): void => {
        const lookup = lookupOfHandle.get(handle);
        const leaf = lookup === undefined ? null : lookups[lookup].leaf(read, path);
        if (leaf === null) throw unsupported("it writes a value of a lookup that isn't a number or boolean in linear memory");
        const { view, stride, offset } = leaf;
        code.push(op.localGet, ...unsigned(handleLocal(handle, "found")), op.if, 0x40);
        labels.push("if");
        code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * (1 + read)));
        code.push(op.localGet, ...unsigned(handleLocal(handle, "row")), op.i32Const, ...signed(stride), op.i32Mul, op.i32Add);
        const integer = integerView(view);
        if (integer) emitInteger(value);
        else if (view === "f32") emitF32Value(value);
        else emit(value);
        const memory = (align: number): number[] => [align, ...unsigned(offset)];
        if (view === "f32") code.push(op.f32Store, ...memory(2));
        else if (view === "f64") code.push(op.f64Store, ...memory(3));
        else {
            const [storeOp, align] = integerStore(view);
            code.push(storeOp, ...memory(align));
        }
        labels.pop();
        code.push(op.end);
    };

    /** Stamps read `read` of the entity `handle` found changed at the run's tick, with its chunk and block, where it keeps ticks. */
    const emitLookupStamp = (handle: number, read: number): void => {
        const lookup = lookupOfHandle.get(handle);
        const declared = lookup === undefined ? undefined : lookups[lookup];
        const w = declared?.written?.indexOf(read) ?? -1;
        if (declared === undefined || w < 0) throw unsupported("it writes a value of a lookup that doesn't list it in write");
        const first = 1 + declared.reads + (declared.watched ?? 0) + 3 * w;
        const address = scratch(i32Type);
        code.push(op.localGet, ...unsigned(handleLocal(handle, "found")), op.if, 0x40);
        labels.push("if");
        // A column keeping no ticks has address 0, and so do its chunks and blocks.
        code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * first), op.localTee, ...unsigned(address));
        code.push(op.if, 0x40);
        labels.push("if");
        for (const [k, shift] of [[0, 0], [1, chunkShift], [2, blockShift]] as const) {
            if (k > 0) code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * (first + k)), op.localSet, ...unsigned(address));
            code.push(op.localGet, ...unsigned(address), op.localGet, ...unsigned(handleLocal(handle, "row")));
            if (shift > 0) code.push(op.i32Const, ...signed(shift), op.i32ShrU);
            code.push(op.i32Const, 2, op.i32Shl, op.i32Add, op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0);
        }
        labels.pop();
        code.push(op.end);
        labels.pop();
        code.push(op.end);
    };

    /** Whether the entity found holds optional read `read`: its record's address of it isn't 0. 0 if nothing was found. */
    const emitLookupHas = (handle: number, read: number): void => {
        code.push(op.localGet, ...unsigned(handleLocal(handle, "found")), op.if, f64Type);
        labels.push("if");
        code.push(op.localGet, ...unsigned(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * (1 + read)), op.i32Const, 0, op.i32Ne, op.f64ConvertI32U);
        code.push(op.else, op.f64Const, ...float64(0), op.end);
        labels.pop();
    };

    /** 1 (f64) if `handle` found an entity holding read component `read` with a truthy value, else 0: a struct always is. */
    const emitLookupTruthy = (handle: number, read: number): void => {
        emitLookupHas(handle, read);
        const lookup = lookupOfHandle.get(handle);
        if (lookup === undefined || lookups[lookup].structured(read)) return;
        code.push(op.f64Const, ...float64(0), op.f64Ne, op.if, f64Type);
        labels.push("if");
        const value: Expression = { kind: "lookupLeaf", handle, read, path: [] };
        emit(value);
        emitTruthy(typeOf(value));
        code.push(op.f64ConvertI32U, op.else, op.f64Const, ...float64(0), op.end);
        labels.pop();
    };

    // ---- Lookups through indexes: probes of a hash table or searches of a sorted index's blocks, and their lists' rows. ----

    const get = (index: number): number[] => [op.localGet, ...unsigned(index)];
    const put = (index: number): number[] => [op.localSet, ...unsigned(index)];
    const tee = (index: number): number[] => [op.localTee, ...unsigned(index)];
    const constant = (value: number): number[] => [op.i32Const, ...signed(value | 0)];
    const load = (offset: number): number[] => [op.i32Load, 2, ...unsigned(offset)];

    /** By lookup through an index, its parameters as locals: addresses and counts as i32, ticks as f64. */
    let indexLocals: number[][] = [];
    /** By lookup through an index, the least stored tick newer than its `lastRun`. */
    let indexNewer: number[] = [];
    /** Which of a hash index's and a sorted index's parameters are f64. */
    const hashTicks = new Set([5, 6]);
    const sortedTicks = new Set([9, 10]);
    const convertIndexParameters = (): void => {
        indexLocals = [];
        indexNewer = [];
        for (let lookup = 0; lookup < lookups.length; lookup++) {
            const index = indexLookups[lookup];
            const locals: number[] = [];
            indexLocals.push(locals);
            if (index === null || index === undefined) continue;
            const ticks = index.kind === "hash" ? hashTicks : sortedTicks;
            for (let k = 0; k < indexParameterCount(index); k++) {
                const f64 = ticks.has(k);
                const target = scratch(f64 ? f64Type : i32Type);
                code.push(...get(indexParameter(lookup, k)));
                if (!f64) code.push(...truncations.i32TruncSatF64U);
                code.push(...put(target));
                locals.push(target);
            }
            indexNewer[lookup] = scratch(i32Type);
            code.push(...get(locals[index.kind === "hash" ? 6 : 10]));
            newerThreshold(indexNewer[lookup]);
        }
    };
    const indexLocal = (lookup: number, k: number): number => indexLocals[lookup][k];
    /** The lookup a handle is of, and its index's description. */
    const indexOf = (handle: number): { readonly lookup: number; readonly index: WasmIndexLookup } => {
        const lookup = lookupOfHandle.get(handle);
        const index = lookup === undefined ? undefined : indexLookups[lookup];
        if (lookup === undefined || index === null || index === undefined) throw unsupported("it reads a list of a lookup that isn't through an index");
        return { lookup, index };
    };
    /** A list handle's i32 locals: a hash list's start, length and bucket; a sorted list's runs and cursor. */
    const listLocal = (handle: number, part: "start" | "length" | "bucket" | "low" | "high" | "second" | "end" | "k" | "first" | "count"): number => {
        const key = `${handle}:list:${part}`;
        let index = handleLocals.get(key);
        if (index === undefined) handleLocals.set(key, index = scratch(i32Type));
        return index;
    };
    /** The key's words of a lookup's probes, as i32 locals. */
    const keyLocals = new Map<string, number>();
    const keyLocal = (lookup: number, word: number): number => {
        const key = `${lookup}:${word}`;
        let index = keyLocals.get(key);
        if (index === undefined) keyLocals.set(key, index = scratch(i32Type));
        return index;
    };

    /** Encodes the f64 on the stack, converted to `value`'s stored type as a store converts it, into the key's words where it goes. */
    const encodeKey = (lookup: number, value: WasmKeyValue): void => {
        const word = keyLocal(lookup, value.word);
        /** The i32 on the stack wrapped to a narrow view's integers, as its typed array stores them. */
        const narrowed = (): void => {
            switch (value.view) {
                case "u8": code.push(...constant(0xFF), op.i32And); return;
                case "u16": code.push(...constant(0xFFFF), op.i32And); return;
                case "i8": code.push(...constant(24), op.i32Shl, ...constant(24), op.i32ShrS); return;
                case "i16": code.push(...constant(16), op.i32Shl, ...constant(16), op.i32ShrS); return;
                default: return;
            }
        };
        switch (value.scalar) {
            case "i32":
                emitToInt32();
                narrowed();
                code.push(...constant(0x80000000), op.i32Xor, ...put(word));
                return;
            case "u32":
                emitToInt32();
                narrowed();
                code.push(...put(word));
                return;
            case "boolean":
                emitToInt32();
                code.push(...constant(0xFF), op.i32And, ...constant(0), op.i32Ne, ...put(word));
                return;
            case "f32": {
                const bits = scratch(i32Type);
                code.push(op.f32DemoteF64, op.i32ReinterpretF32, ...tee(bits));
                // NaN last, -0 as +0, a negative's bits flipped, a positive's sign set.
                code.push(...constant(0x7F800000), op.i32And, ...constant(0x7F800000), op.i32Eq);
                code.push(...get(bits), ...constant(0x7FFFFF), op.i32And, ...constant(0), op.i32Ne, op.i32And);
                code.push(op.if, i32Type, ...constant(-1), op.else);
                code.push(...get(bits), ...constant(0x80000000), op.i32Eq, op.if, i32Type, ...constant(0x80000000), op.else);
                code.push(...get(bits), ...constant(31), op.i32ShrU, op.if, i32Type, ...get(bits), ...constant(-1), op.i32Xor, op.else, ...get(bits), ...constant(0x80000000), op.i32Or, op.end);
                code.push(op.end, op.end, ...put(word));
                return;
            }
            default: {
                const wide = scratch(i64Type);
                const high = scratch(i32Type);
                const low = scratch(i32Type);
                const next = keyLocal(lookup, value.word + 1);
                code.push(op.i64ReinterpretF64, ...tee(wide), op.i64Const, 32, op.i64ShrU, op.i32WrapI64, ...put(high));
                code.push(...get(wide), op.i32WrapI64, ...put(low));
                code.push(...get(high), ...constant(0x7FF00000), op.i32And, ...constant(0x7FF00000), op.i32Eq);
                code.push(...get(high), ...constant(0xFFFFF), op.i32And, ...get(low), op.i32Or, ...constant(0), op.i32Ne, op.i32And);
                code.push(op.if, 0x40, ...constant(-1), ...put(word), ...constant(-1), ...put(next), op.else);
                code.push(...get(high), ...constant(0x80000000), op.i32Eq, ...get(low), op.i32Eqz, op.i32And);
                code.push(op.if, 0x40, ...constant(0x80000000), ...put(word), ...constant(0), ...put(next), op.else);
                code.push(...get(high), ...constant(31), op.i32ShrU);
                code.push(op.if, 0x40, ...get(high), ...constant(-1), op.i32Xor, ...put(word), ...get(low), ...constant(-1), op.i32Xor, ...put(next));
                code.push(op.else, ...get(high), ...constant(0x80000000), op.i32Or, ...put(word), ...get(low), ...put(next), op.end);
                code.push(op.end, op.end);
                return;
            }
        }
    };

    /** Points row handle `row` at an entry's archetype and row, found when its archetype holds what the lookup reads. */
    const bindRow = (row: number, lookup: number, archetype: number, entryRow: number): void => {
        const found = handleLocal(row, "found");
        const record = handleLocal(row, "record");
        const words = 1 + lookups[lookup].reads;
        code.push(...constant(0), ...put(found));
        code.push(op.block, 0x40);
        code.push(...get(archetype), ...get(directoryCount(lookup)), op.i32GeU, op.brIf, 0);
        code.push(...get(directory(lookup)), ...get(archetype), ...constant(4 * words), op.i32Mul, op.i32Add, ...tee(record));
        code.push(...load(0), op.i32Eqz, op.brIf, 0);
        code.push(...get(entryRow), ...put(handleLocal(row, "row")), ...constant(1), ...put(found));
        code.push(op.end);
    };

    /** Fenwick tree sum of the lengths of the blocks before position `k` (an i32 local), left on the stack. */
    const emitPrefix = (lookup: number, k: number): void => {
        const node = scratch(i32Type);
        const sum = scratch(i32Type);
        const counts = indexLocal(lookup, 5);
        code.push(...constant(0), ...put(sum), ...get(k), ...put(node));
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(...get(node), op.i32Eqz, op.brIf, 1);
        code.push(...get(sum), ...get(counts), ...get(node), ...constant(2), op.i32Shl, op.i32Add, ...load(0), op.i32Add, ...put(sum));
        code.push(...get(node), ...get(node), ...constant(0), ...get(node), op.i32Sub, op.i32And, op.i32Sub, ...put(node), op.br, 0);
        code.push(op.end, op.end, ...get(sum));
    };

    /** The position in `order` of the block holding entry position `position` (an i32 local), into `k`. */
    const emitBlockAt = (lookup: number, position: number, k: number): void => {
        const remaining = scratch(i32Type);
        const step = scratch(i32Type);
        const next = scratch(i32Type);
        const blocks = indexLocal(lookup, 1);
        const counts = indexLocal(lookup, 5);
        code.push(...constant(0), ...put(k), ...get(position), ...put(remaining));
        // The largest power of two at most `blocks`, or 0 without blocks.
        code.push(...get(blocks), op.i32Eqz, op.if, i32Type, ...constant(0), op.else, ...constant(1), ...constant(31), ...get(blocks), op.i32Clz, op.i32Sub, op.i32Shl, op.end, ...put(step));
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(...get(step), op.i32Eqz, op.brIf, 1);
        code.push(...get(k), ...get(step), op.i32Add, ...tee(next), ...get(blocks), op.i32LeU);
        code.push(op.if, 0x40);
        code.push(...get(counts), ...get(next), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...get(remaining), op.i32LeU);
        code.push(op.if, 0x40, ...get(next), ...put(k), ...get(remaining), ...get(counts), ...get(next), ...constant(2), op.i32Shl, op.i32Add, ...load(0), op.i32Sub, ...put(remaining), op.end);
        code.push(op.end);
        code.push(...get(step), ...constant(1), op.i32ShrU, ...put(step), op.br, 0);
        code.push(op.end, op.end);
    };

    /**
     * Leaves 1 when the key at `address` (an i32 local) passes against the key's first `count` words: after them, or
     * with `after` false, not before them, comparing unsigned words in order.
     */
    const emitPasses = (lookup: number, address: number, count: number, after: boolean): void => {
        const passes = scratch(i32Type);
        const word = scratch(i32Type);
        code.push(...constant(after ? 0 : 1), ...put(passes));
        code.push(op.block, 0x40);
        for (let w = 0; w < count; w++) {
            code.push(...get(address), ...load(4 * w), ...tee(word), ...get(keyLocal(lookup, w)), op.i32Ne);
            code.push(op.if, 0x40, ...get(word), ...get(keyLocal(lookup, w)), op.i32GtU, ...put(passes), op.br, 1, op.end);
        }
        code.push(op.end, ...get(passes));
    };

    /**
     * The first entry position whose key's first `count` words pass, into `result`: a search over the blocks' fences,
     * then within a block. A lower bound leaves the list's cursor at its block.
     */
    const emitBound = (lookup: number, index: WasmIndexLookup, count: number, after: boolean, result: number, list: number): void => {
        if (count === 0) {
            code.push(...(after ? get(indexLocal(lookup, 6)) : constant(0)), ...put(result));
            return;
        }
        const low = scratch(i32Type);
        const high = scratch(i32Type);
        const middle = scratch(i32Type);
        const address = scratch(i32Type);
        const block = scratch(i32Type);
        const base = scratch(i32Type);
        const fences = indexLocal(lookup, 0);
        const blocks = indexLocal(lookup, 1);
        const fenceBytes = 4 * (index.words + 1);
        const entryBytes = 4 * index.stride;
        const search = (from: () => void, length: () => void, at: () => void): void => {
            code.push(...constant(0), ...put(low));
            length();
            code.push(...put(high));
            code.push(op.block, 0x40, op.loop, 0x40);
            code.push(...get(low), ...get(high), op.i32GeU, op.brIf, 1);
            code.push(...get(low), ...get(high), op.i32Add, ...constant(1), op.i32ShrU, ...put(middle));
            at();
            code.push(...put(address));
            emitPasses(lookup, address, count, after);
            code.push(op.if, 0x40, ...get(middle), ...put(high), op.else, ...get(middle), ...constant(1), op.i32Add, ...put(low), op.end);
            code.push(op.br, 0, op.end, op.end);
            void from;
        };
        search(() => {}, () => code.push(...get(blocks)), () => code.push(...get(fences), ...get(middle), ...constant(fenceBytes), op.i32Mul, op.i32Add));
        // Past the last block: the size.
        code.push(...get(low), ...get(blocks), op.i32GeU, op.if, 0x40, ...get(indexLocal(lookup, 6)), ...put(result), op.else);
        const k = scratch(i32Type);
        code.push(...get(low), ...put(k));
        code.push(...get(indexLocal(lookup, 2)), ...get(k), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...put(block));
        code.push(...get(indexLocal(lookup, 4)), ...get(block), ...constant(entryBytes * 128), op.i32Mul, op.i32Add, ...put(base));
        search(() => {}, () => code.push(...get(indexLocal(lookup, 3)), ...get(block), ...constant(2), op.i32Shl, op.i32Add, ...load(0)),
            () => code.push(...get(base), ...get(middle), ...constant(entryBytes), op.i32Mul, op.i32Add));
        emitPrefix(lookup, k);
        if (!after) {
            const first = scratch(i32Type);
            code.push(...tee(first), ...get(low), op.i32Add, ...put(result));
            code.push(...get(k), ...put(listLocal(list, "k")), ...get(first), ...put(listLocal(list, "first")));
            code.push(...get(indexLocal(lookup, 3)), ...get(block), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...put(listLocal(list, "count")));
        }
        else code.push(...get(low), op.i32Add, ...put(result));
        code.push(op.end);
    };

    /** Looks a key up, into list handle `list`, and its first row into `first`. */
    const emitProbe = (list: number, first: number, probe: number, values: readonly Expression[]): void => {
        const { lookup, index } = indexOf(list);
        const plan = index.probe(probe);
        if (plan === null) throw unsupported("it looks up an index by a key WASM can't encode");
        let next = 0;
        const encode = (targets: readonly WasmKeyValue[]): void => {
            for (const target of targets) {
                const value = values[next++];
                if (value === undefined) throw unsupported("it looks up an index with fewer values than its key has");
                emit(value);
                encodeKey(lookup, target);
            }
        };
        encode(plan.values);
        if (index.kind === "hash") {
            const hash = scratch(i32Type);
            const slot = scratch(i32Type);
            const address = scratch(i32Type);
            const filled = scratch(i32Type);
            const base = scratch(i32Type);
            const bucket = listLocal(list, "bucket");
            const slots = indexLocal(lookup, 0);
            const mask = indexLocal(lookup, 1);
            const records = indexLocal(lookup, 2);
            const recordBytes = 4 * index.stride;
            code.push(...constant(0x811C9DC5), ...put(hash));
            for (let w = 0; w < index.words; w++) {
                code.push(...get(hash), ...get(keyLocal(lookup, w)), op.i32Xor, ...constant(0x9E3779B1), op.i32Mul, ...tee(hash), ...get(hash), ...constant(15), op.i32ShrU, op.i32Xor, ...put(hash));
            }
            code.push(...get(hash), ...get(hash), ...constant(16), op.i32ShrU, op.i32Xor, ...constant(0x85EBCA6B), op.i32Mul, ...put(hash));
            code.push(...get(hash), ...get(hash), ...constant(13), op.i32ShrU, op.i32Xor, ...constant(0xC2B2AE35), op.i32Mul, ...put(hash));
            code.push(...get(hash), ...get(hash), ...constant(16), op.i32ShrU, op.i32Xor, ...put(hash));
            code.push(...get(hash), ...get(mask), op.i32And, ...put(slot), ...constant(-1), ...put(bucket));
            code.push(op.block, 0x40, op.loop, 0x40);
            code.push(...get(slots), ...get(slot), ...constant(8), op.i32Mul, op.i32Add, ...tee(address), ...load(4), ...tee(filled), op.i32Eqz, op.brIf, 1);
            code.push(...get(address), ...load(0), ...get(hash), op.i32Eq, op.if, 0x40);
            code.push(...get(records), ...get(filled), ...constant(1), op.i32Sub, ...constant(recordBytes), op.i32Mul, op.i32Add, ...put(base));
            code.push(...constant(1));
            for (let w = 0; w < index.words; w++) code.push(...get(base), ...load(16 + 4 * w), ...get(keyLocal(lookup, w)), op.i32Eq, op.i32And);
            code.push(op.if, 0x40, ...get(filled), ...constant(1), op.i32Sub, ...put(bucket), op.br, 3, op.end);
            code.push(op.end);
            code.push(...get(slot), ...constant(1), op.i32Add, ...get(mask), op.i32And, ...put(slot), op.br, 0);
            code.push(op.end, op.end);
            code.push(...get(bucket), ...constant(0), op.i32LtS, op.if, 0x40, ...constant(0), ...put(listLocal(list, "start")), ...constant(0), ...put(listLocal(list, "length")));
            code.push(op.else);
            code.push(...get(records), ...get(bucket), ...constant(recordBytes), op.i32Mul, op.i32Add, ...tee(base), ...load(4), ...put(listLocal(list, "start")));
            code.push(...get(base), ...load(8), ...put(listLocal(list, "length")));
            code.push(op.end);
        }
        else {
            const low = listLocal(list, "low");
            const high = listLocal(list, "high");
            const second = listLocal(list, "second");
            const end = listLocal(list, "end");
            code.push(...constant(0), ...put(second), ...constant(0), ...put(end), ...constant(0), ...put(listLocal(list, "count")));
            if (plan.comparisons === null) {
                emitBound(lookup, index, plan.prefixWords, false, low, list);
                emitBound(lookup, index, plan.prefixWords, true, high, list);
            }
            else {
                emitBound(lookup, index, plan.prefixWords, false, low, list);
                emitBound(lookup, index, plan.prefixWords, true, high, list);
                const bound = scratch(i32Type);
                const unequalLow = scratch(i32Type);
                const unequalHigh = scratch(i32Type);
                code.push(...constant(-1), ...put(unequalLow));
                const raise = (): void => { code.push(...get(bound), ...get(low), ...get(bound), ...get(low), op.i32GtS, op.select, ...put(low)); };
                const lower = (): void => { code.push(...get(bound), ...get(high), ...get(bound), ...get(high), op.i32LtS, op.select, ...put(high)); };
                for (const comparison of plan.comparisons) {
                    encode(comparison.values);
                    switch (comparison.operator) {
                        case ">=": emitBound(lookup, index, comparison.words, false, bound, list); raise(); break;
                        case ">": emitBound(lookup, index, comparison.words, true, bound, list); raise(); break;
                        case "<": emitBound(lookup, index, comparison.words, false, bound, list); lower(); break;
                        case "<=": emitBound(lookup, index, comparison.words, true, bound, list); lower(); break;
                        case "==":
                            emitBound(lookup, index, comparison.words, false, bound, list); raise();
                            emitBound(lookup, index, comparison.words, true, bound, list); lower();
                            break;
                        case "!=":
                            emitBound(lookup, index, comparison.words, false, unequalLow, list);
                            emitBound(lookup, index, comparison.words, true, unequalHigh, list);
                            break;
                        default: throw unsupported(`it compares an index's key with ${comparison.operator}, which WASM's lookups don't`);
                    }
                }
                // An empty range, and without `!=`'s, one run; with it, the rows before and after the value.
                code.push(...get(high), ...get(low), op.i32LtS, op.if, 0x40, ...get(low), ...put(high), op.end);
                code.push(...get(unequalLow), ...constant(0), op.i32GeS, op.if, 0x40);
                // second = max(low, min(high, unequalHigh)); end = high; high = min(high, max(low, unequalLow))
                code.push(...get(unequalHigh), ...get(high), ...get(unequalHigh), ...get(high), op.i32LtS, op.select, ...put(second));
                code.push(...get(second), ...get(low), ...get(second), ...get(low), op.i32GtS, op.select, ...put(second));
                code.push(...get(high), ...put(end));
                code.push(...get(unequalLow), ...get(low), ...get(unequalLow), ...get(low), op.i32GtS, op.select, ...put(bound));
                code.push(...get(bound), ...get(high), ...get(bound), ...get(high), op.i32LtS, op.select, ...put(high));
                code.push(...get(second), ...get(end), op.i32GeS, op.if, 0x40, ...constant(0), ...put(second), ...constant(0), ...put(end), op.end);
                code.push(op.end);
            }
            // The cursor holds the block of the last lower bound, which needn't be the first row's: `count` 0 marks it unknown.
            code.push(...constant(0), ...put(listLocal(list, "count")));
        }
        emitListRowAt(first, list, () => code.push(op.f64Const, ...float64(0)));
    };

    /** How many rows a list holds, as an i32 on the stack. */
    const emitListCount = (list: number): void => {
        const { index } = indexOf(list);
        if (index.kind === "hash") code.push(...get(listLocal(list, "length")));
        else code.push(...get(listLocal(list, "high")), ...get(listLocal(list, "low")), op.i32Sub, ...get(listLocal(list, "end")), ...get(listLocal(list, "second")), op.i32Sub, op.i32Add);
    };

    const emitListLength = (list: number): void => {
        emitListCount(list);
        code.push(op.f64ConvertI32U);
    };

    /** Points row handle `row` at row `index` (an f64 the callback leaves) of list handle `list`, or at none outside it. */
    const emitListRowAt = (row: number, list: number, index: () => void): void => {
        const { lookup, index: structure } = indexOf(list);
        const value = scratch(f64Type);
        const position = scratch(i32Type);
        const archetype = scratch(i32Type);
        const entryRow = scratch(i32Type);
        const entry = scratch(i32Type);
        code.push(...constant(0), ...put(handleLocal(row, "found")));
        index();
        code.push(...tee(value), op.f64Const, ...float64(0), op.f64Ge, ...get(value));
        emitListCount(list);
        code.push(op.f64ConvertI32U, op.f64Lt, op.i32And, op.if, 0x40);
        code.push(...get(value), ...truncations.i32TruncSatF64U, ...put(position));
        if (structure.kind === "hash") {
            code.push(...get(indexLocal(lookup, 3)), ...get(listLocal(list, "start")), ...get(position), op.i32Add, ...constant(12), op.i32Mul, op.i32Add, ...put(entry));
            code.push(...get(entry), ...load(4), ...put(archetype), ...get(entry), ...load(8), ...put(entryRow));
        }
        else {
            const runLength = scratch(i32Type);
            const k = listLocal(list, "k");
            const first = listLocal(list, "first");
            const count = listLocal(list, "count");
            // The position among the entries: in the first run, or the second.
            code.push(...get(listLocal(list, "high")), ...get(listLocal(list, "low")), op.i32Sub, ...tee(runLength), ...get(position), op.i32GtU);
            code.push(op.if, i32Type, ...get(listLocal(list, "low")), ...get(position), op.i32Add, op.else, ...get(listLocal(list, "second")), ...get(position), op.i32Add, ...get(runLength), op.i32Sub, op.end, ...put(position));
            // Outside the cursor's block: find it.
            code.push(...get(position), ...get(first), op.i32Sub, ...get(count), op.i32GeU, op.if, 0x40);
            emitBlockAt(lookup, position, k);
            emitPrefix(lookup, k);
            code.push(...put(first));
            code.push(...get(indexLocal(lookup, 3)), ...get(indexLocal(lookup, 2)), ...get(k), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...put(count));
            code.push(op.end);
            const entryBytes = 4 * structure.stride;
            code.push(...get(indexLocal(lookup, 4)), ...get(indexLocal(lookup, 2)), ...get(k), ...constant(2), op.i32Shl, op.i32Add, ...load(0), ...constant(entryBytes * 128), op.i32Mul, op.i32Add);
            code.push(...get(position), ...get(first), op.i32Sub, ...constant(entryBytes), op.i32Mul, op.i32Add, ...put(entry));
            code.push(...get(entry), ...load(4 * (structure.words + 1)), ...put(archetype), ...get(entry), ...load(4 * (structure.words + 2)), ...put(entryRow));
        }
        bindRow(row, lookup, archetype, entryRow);
        code.push(op.end);
    };

    const emitListRow = (row: number, list: number, index: Expression): void => emitListRowAt(row, list, () => emit(index));

    /** Leaves 1 when any of a segment tree's ticks over the blocks around entry positions `low` to `high` (i32 locals) is newer than `since`. */
    const emitRunChanged = (lookup: number, tree: number, low: number, high: number): void => {
        const from = scratch(i32Type);
        const to = scratch(i32Type);
        const position = scratch(i32Type);
        const node = scratch(i32Type);
        const limit = scratch(i32Type);
        const newer = scratch(i32Type);
        const size = indexLocal(lookup, 6);
        const leaves = indexLocal(lookup, 8);
        // Clamped to the entries: max(low - 1, 0) and min(high, size - 1), then their blocks.
        code.push(...get(low), ...constant(1), op.i32Sub, ...tee(position), ...constant(0), ...get(position), ...constant(0), op.i32GtS, op.select, ...tee(position));
        code.push(...get(size), ...constant(1), op.i32Sub, ...get(position), ...get(size), ...constant(1), op.i32Sub, op.i32LtS, op.select, ...put(position));
        emitBlockAt(lookup, position, from);
        code.push(...get(high), ...get(size), ...constant(1), op.i32Sub, ...get(high), ...get(size), ...constant(1), op.i32Sub, op.i32LtS, op.select, ...put(position));
        emitBlockAt(lookup, position, to);
        code.push(...constant(0), ...put(newer));
        code.push(...get(from), ...get(leaves), op.i32Add, ...put(node), ...get(to), ...get(leaves), op.i32Add, ...constant(1), op.i32Add, ...put(limit));
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(...get(node), ...get(limit), op.i32GeU, op.brIf, 1);
        code.push(...get(node), ...constant(1), op.i32And, op.if, 0x40);
        code.push(...get(newer), ...get(tree), ...get(node), ...constant(2), op.i32Shl, op.i32Add, op.i32Load, 2, 0, ...get(indexNewer[lookup]), op.i32Sub, op.i32Const, 0, op.i32GtS, op.i32Or, ...put(newer), ...get(node), ...constant(1), op.i32Add, ...put(node));
        code.push(op.end);
        code.push(...get(limit), ...constant(1), op.i32And, op.if, 0x40);
        code.push(...get(limit), ...constant(1), op.i32Sub, ...tee(limit), ...constant(2), op.i32Shl, ...get(tree), op.i32Add, op.i32Load, 2, 0, ...get(indexNewer[lookup]), op.i32Sub, op.i32Const, 0, op.i32GtS, ...get(newer), op.i32Or, ...put(newer));
        code.push(op.end);
        code.push(...get(node), ...constant(1), op.i32ShrU, ...put(node), ...get(limit), ...constant(1), op.i32ShrU, ...put(limit), op.br, 0);
        code.push(op.end, op.end);
        code.push(...get(newer));
    };

    /** Whether a list changed since its system last ran, as an f64 of 0 or 1. */
    const emitListChanged = (list: number): void => {
        const { lookup, index } = indexOf(list);
        if (index.kind === "hash") {
            const bucket = listLocal(list, "bucket");
            const since = indexLocal(lookup, 6);
            code.push(...get(bucket), ...constant(0), op.i32LtS, op.if, i32Type, ...get(indexLocal(lookup, 5)), ...get(since), op.f64Gt, op.else);
            code.push(...get(indexLocal(lookup, 4)), ...get(bucket), ...constant(2), op.i32Shl, op.i32Add, op.i32Load, 2, 0, ...get(indexNewer[lookup]), op.i32Sub, op.i32Const, 0, op.i32GtS);
            for (let k = 0; k < index.watched; k++) code.push(...get(indexLocal(lookup, 7 + k)), ...get(bucket), ...constant(2), op.i32Shl, op.i32Add, op.i32Load, 2, 0, ...get(indexNewer[lookup]), op.i32Sub, op.i32Const, 0, op.i32GtS, op.i32Or);
            code.push(op.end, op.f64ConvertI32U);
            return;
        }
        const trees = [indexLocal(lookup, 7), ...Array.from({ length: index.watched }, (_, k) => indexLocal(lookup, 11 + k))];
        code.push(...get(indexLocal(lookup, 1)), op.i32Eqz, op.if, i32Type, ...get(indexLocal(lookup, 9)), ...get(indexLocal(lookup, 10)), op.f64Gt, op.else);
        code.push(...constant(0));
        for (const tree of trees) {
            emitRunChanged(lookup, tree, listLocal(list, "low"), listLocal(list, "high"));
            code.push(op.i32Or);
            code.push(...get(listLocal(list, "end")), ...get(listLocal(list, "second")), op.i32GtS, op.if, i32Type);
            emitRunChanged(lookup, tree, listLocal(list, "second"), listLocal(list, "end"));
            code.push(op.else, ...constant(0), op.end, op.i32Or);
        }
        code.push(op.end, op.f64ConvertI32U);
    };

    /** A leaf of a row handle's row, through its directory record's column `word`, or NaN without a row. */
    const emitRecordLeaf = (handle: number, word: number, column: Omit<WasmColumn, "component">): void => {
        const { view, stride, offset, boolean } = column;
        code.push(...get(handleLocal(handle, "found")), op.if, f64Type);
        code.push(...get(handleLocal(handle, "record")), op.i32Load, 2, ...unsigned(4 * word));
        code.push(...get(handleLocal(handle, "row")), ...constant(stride), op.i32Mul, op.i32Add);
        const memory = (align: number): number[] => [align, ...unsigned(offset)];
        if (boolean) code.push(integerLoad(view)[0], ...memory(integerLoad(view)[1]), op.i32Const, 0, op.i32Ne, op.f64ConvertI32U);
        else if (view === "f32") code.push(op.f32Load, ...memory(2), op.f64PromoteF32);
        else if (view === "f64") code.push(op.f64Load, ...memory(3));
        else code.push(integerLoad(view)[0], ...memory(integerLoad(view)[1]), isSigned(view) ? op.f64ConvertI32S : op.f64ConvertI32U);
        code.push(op.else, op.f64Const, ...float64(NaN), op.end);
    };

    const emitRowLeaf = (row: number, leaf: number): void => {
        const { index } = indexOf(row);
        const found = index.rowLeaf(leaf);
        if (found === null) throw unsupported("it reads a value of an index's row that isn't stored in linear memory");
        // Word 1 is the archetype's entities, so a read's column is at 2 + read.
        emitRecordLeaf(row, 2 + found.read, found.column);
    };

    const emitRowEntity = (row: number): void => {
        indexOf(row);
        emitRecordLeaf(row, 1, { view: "f64", stride: 8, offset: 0, boolean: false });
    };

    /**
     * Sets the chunk or block tick, by `shift`, of the row `rowOffset` rows past the current one, unless it's muted
     * or every row's is stamped up front.
     */
    const stampDense = (dense: number, shift: number, rowOffset: number): void => {
        if (columns[dense].muted === true || everyRow.has(dense)) return;
        code.push(op.localGet, ...unsigned(columnParameter(dense)), op.localGet, ...unsigned(rowLocal));
        if (rowOffset !== 0) code.push(op.i32Const, ...signed(rowOffset), op.i32Add);
        code.push(op.i32Const, ...signed(shift), op.i32ShrU, op.i32Const, 2, op.i32Shl, op.i32Add, op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0);
    };

    /** A column's load and store, of its element at the address on the stack, in its register type. */
    const loadOf = ({ view, offset: own }: WasmColumn, offset = own): number[] =>
        view === "f32" ? [op.f32Load, 2, ...unsigned(offset)] : view === "f64" ? [op.f64Load, 3, ...unsigned(offset)] : [...integerLoad(view), ...unsigned(offset)];
    const storeOf = ({ view, offset: own }: WasmColumn, offset = own): number[] =>
        view === "f32" ? [op.f32Store, 2, ...unsigned(offset)] : view === "f64" ? [op.f64Store, 3, ...unsigned(offset)] : [...integerStore(view), ...unsigned(offset)];

    /**
     * Whether an `if` runs branch-free: each arm only stores to row columns, stamps them and assigns locals, with cheap
     * values and a few of them. Its stores then write the new value or the one there, by the predicate, which spends a
     * few instructions on every row to save mispredicting on rows whose data decides the branch. An `if` holding
     * another branches, as a chain of tests a row mostly takes the same way predicts well and runs only its own arm.
     */
    const predicable = (current: Extract<Statement, { kind: "if" }>): boolean => {
        const budget = { left: 8 };
        const fits = (statements: readonly Statement[]): boolean => statements.every(inner => {
            if (--budget.left < 0) return false;
            switch (inner.kind) {
                case "stamp": return true;
                case "store": return columns[inner.column].component >= 0 && rowAddresses.has(inner.column) && cheap(inner.value);
                case "set": return !accumulators.includes(inner.local) && cheap(inner.value);
                case "resourceStore": return cheap(inner.element) && cheap(inner.value);
                default: return false;
            }
        });
        return cheap(current.test) && fits(current.consequent) && fits(current.alternate);
    };

    /** Runs statements where the i32 `predicate` holds, or where it doesn't with `negated`, without branching. */
    const predicated = (statements: readonly Statement[], predicate: number, negated: boolean): void => {
        const emitPredicate = (): void => {
            code.push(op.localGet, ...unsigned(predicate));
            if (negated) code.push(op.i32Eqz);
        };
        for (const inner of statements) {
            if (inner.kind === "set") {
                emitAssigned(inner.local, inner.value);
                code.push(op.localGet, ...unsigned(local(inner.local)));
                emitPredicate();
                code.push(op.select, op.localSet, ...unsigned(local(inner.local)));
                guarded.delete(inner.local);
            }
            else if (inner.kind === "store") {
                const { view } = columns[inner.column];
                const register = registers.get(inner.column) ?? -1;
                if (view === "f32" || view === "f64") emit(inner.value);
                else emitInteger(inner.value);
                if (view === "f32") code.push(op.f32DemoteF64);
                code.push(op.localGet, ...unsigned(register));
                emitPredicate();
                code.push(op.select, op.localSet, ...unsigned(register));
            }
            else if (inner.kind === "resourceStore") storeResourceElement(inner.index, inner.element, inner.value, emitPredicate);
            else if (inner.kind === "stamp") {
                // The tick, or the one there where the predicate doesn't hold, at the row, which is this call's alone.
                const stampAt = (emitAddress: () => void): void => {
                    emitAddress();
                    code.push(op.localGet, ...unsigned(tickLocal));
                    emitAddress();
                    code.push(op.i32Load, 2, 0);
                    emitPredicate();
                    code.push(op.select, op.i32Store, 2, 0);
                };
                if (columns[inner.column].muted !== true) stampAt(() => address(inner.column));
                // A block or chunk is other workers' rows' too, so where the predicate holds it's written the tick, and
                // never written back what was read.
                for (const [dense, shift] of [[inner.blocks, blockShift], [inner.chunks, chunkShift]] as const) {
                    if (columns[dense].muted === true || everyRow.has(dense)) continue;
                    emitPredicate();
                    code.push(op.if, 0x40, op.localGet, ...unsigned(columnParameter(dense)), op.localGet, ...unsigned(rowLocal), op.i32Const, ...signed(shift), op.i32ShrU, op.i32Const, 2, op.i32Shl, op.i32Add);
                    code.push(op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0, op.end);
                }
            }
        }
    };

    const statement = (current: Statement): void => {
        switch (current.kind) {
            case "set":
                emitAssigned(current.local, current.value);
                code.push(op.localSet, ...unsigned(local(current.local)));
                guarded.delete(current.local);
                return;
            case "store": return store(current.column, current.value);
            case "resourceStore": return storeResourceElement(current.index, current.element, current.value);
            // A chunk column stays when its row column is muted, for a component held on the GPU.
            case "stamp":
                if (columns[current.column].muted !== true) store(current.column, "tick");
                stampDense(current.blocks, blockShift, 0);
                stampDense(current.chunks, chunkShift, 0);
                return;
            case "if":
                if (predicable(current)) {
                    const stored = [...new Set([...current.consequent, ...current.alternate].flatMap(inner => inner.kind === "store" ? [inner.column] : []))];
                    for (const column of stored) {
                        const register = scratch(registerType(columns[column].view));
                        address(column);
                        code.push(...loadOf(columns[column]), op.localSet, ...unsigned(register));
                        registers.set(column, register);
                    }
                    const predicate = scratch(i32Type);
                    emitCondition(current.test);
                    code.push(op.localSet, ...unsigned(predicate));
                    withFacts(current.test, () => predicated(current.consequent, predicate, false));
                    predicated(current.alternate, predicate, true);
                    for (const column of stored) {
                        address(column);
                        code.push(op.localGet, ...unsigned(registers.get(column) ?? 0), ...storeOf(columns[column]));
                        registers.delete(column);
                    }
                    return;
                }
                emitCondition(current.test);
                code.push(op.if, 0x40);
                labels.push("if");
                withFacts(current.test, () => { for (const inner of current.consequent) statement(inner); });
                if (current.alternate.length > 0) {
                    code.push(op.else);
                    for (const inner of current.alternate) statement(inner);
                }
                labels.pop();
                code.push(op.end);
                return;
            case "block": case "loop":
                code.push(current.kind === "block" ? op.block : op.loop, 0x40);
                labels.push("program");
                for (const inner of current.body) statement(inner);
                labels.pop();
                code.push(op.end);
                return;
            case "branch": code.push(op.br, ...unsigned(wasmDepth(current.depth))); return;
            case "branchIf":
                emitCondition(current.test);
                code.push(op.brIf, ...unsigned(wasmDepth(current.depth)));
                return;
            case "next": code.push(op.br, ...unsigned(labels.length - 1 - labels.lastIndexOf("next"))); return;
            case "find": return emitFind(current.handle, current.lookup, current.entity);
            case "lookupStore": return emitLookupStore(current.handle, current.read, current.path, current.value);
            case "lookupStamp": return emitLookupStamp(current.handle, current.read);
            case "probe": return emitProbe(current.list, current.first, current.probe, current.values);
            case "listRow": return emitListRow(current.row, current.list, current.index);
        }
    };

    // ---- SIMD. f32 lanes compute at storage precision, so results may differ from the scalar path; f64 lanes don't. ----

    const v128Type = 0x7b;
    const simd = (operation: number): number[] => [0xfd, ...unsigned(operation)];
    const vop = {
        load: 0, store: 11, const: 12, shuffle: 13, i32Splat: 17, f32Splat: 19, f64Splat: 20, i32ExtractLane: 27, i32ReplaceLane: 28,
        i32Eq: 55, i32Ne: 56, i32LtS: 57, i32LtU: 58, i32GtS: 59, i32GtU: 60, i32LeS: 61, i32LeU: 62, i32GeS: 63, i32GeU: 64, xor: 81,
        f32ExtractLane: 31, f32ReplaceLane: 32, f64ReplaceLane: 34, i32TruncSatF32S: 248, f32ConvertI32S: 250, f32ConvertI32U: 251,
        i32Neg: 161, i32Shl: 171, i32ShrS: 172, i32ShrU: 173, i32Add: 174, i32Sub: 177, i32Mul: 181, i32MinS: 182, i32MinU: 183, i32MaxS: 184, i32MaxU: 185,
        i64x2ExtmulLowI32x4S: 220, i64x2ExtmulHighI32x4S: 221, i64x2ExtmulLowI32x4U: 222, i64x2ExtmulHighI32x4U: 223,
        f32Eq: 65, f32Ne: 66, f32Lt: 67, f32Gt: 68, f32Le: 69, f32Ge: 70,
        f64Gt: 74, not: 77, and: 78, andNot: 79, or: 80, bitselect: 82, anyTrue: 83,
        store32Lane: 90, store64Lane: 91, load32Zero: 92, load64Zero: 93,
        i16x8ExtendLowI8x16S: 135, i16x8ExtendLowI8x16U: 137, i32x4ExtendLowI16x8S: 167, i32x4ExtendLowI16x8U: 169,
        f64Eq: 71, f64Ne: 72, f64Lt: 73, f64Le: 75, f64Ge: 76, f32DemoteF64Zero: 94, f64PromoteLowF32: 95,
        f32Ceil: 103, f32Floor: 104, f32Trunc: 105, f64Ceil: 116, f64Floor: 117, f64Trunc: 122, i64ExtendLowS: 199, i64ExtendHighS: 200,
        f32Abs: 224, f32Neg: 225, f32Sqrt: 227, f32Add: 228, f32Sub: 229, f32Mul: 230, f32Div: 231, f32Min: 232, f32Max: 233,
        f64Abs: 236, f64Neg: 237, f64Sqrt: 239, f64Add: 240, f64Sub: 241, f64Mul: 242, f64Div: 243, f64Min: 244, f64Max: 245,
    } as const;
    /**
     * The float leaves lanes hold: f64 when every float field is an f64, which lanes then load, compute and store as
     * they're stored; otherwise f32.
     */
    const fields = columns.filter(column => column.component >= 0 && !column.boolean && (column.view === "f32" || column.view === "f64"));
    const storageView: "f32" | "f64" = fields.length > 0 && fields.every(column => column.view === "f64") ? "f64" : "f32";
    const storage64 = storageView === "f64";
    /** Bytes of one stored float leaf. */
    const leafBytes = storage64 ? 8 : 4;
    /** f64 lanes: each vector holds two values, each operation the f64 one, so lanes compute as the scalar path does. */
    const wide = !storagePrecision || storage64;
    /** Values one vector holds. */
    const vectorLanes = wide ? 2 : 4;
    /** Bytes of storage one vector covers: four f32 lanes, two f32s promoted to f64, or two f64s. */
    const laneBytes = vectorLanes * leafBytes;
    const float32 = (value: number): number[] => [...new Uint8Array(new Float32Array([value]).buffer)];
    const vectorConstant = (values: readonly number[]): number[] => wide
        ? [...simd(vop.const), ...[0, 1].flatMap(lane => float64(values[lane] ?? 0))]
        : [...simd(vop.const), ...[0, 1, 2, 3].flatMap(lane => float32(values[lane] ?? 0))];
    const splatConstant = (value: number): number[] => vectorConstant([value, value, value, value]);
    const arithmeticVector = wide
        ? { "+": vop.f64Add, "-": vop.f64Sub, "*": vop.f64Mul, "/": vop.f64Div }
        : { "+": vop.f32Add, "-": vop.f32Sub, "*": vop.f32Mul, "/": vop.f32Div };
    const unaryVector: { readonly [name: string]: number | undefined } = wide
        ? { abs: vop.f64Abs, sqrt: vop.f64Sqrt, floor: vop.f64Floor, ceil: vop.f64Ceil, trunc: vop.f64Trunc }
        : { abs: vop.f32Abs, sqrt: vop.f32Sqrt, floor: vop.f32Floor, ceil: vop.f32Ceil, trunc: vop.f32Trunc };
    const negateVector = wide ? vop.f64Neg : vop.f32Neg;
    const comparisonVector: { readonly [operator: string]: number | undefined } = wide
        ? { "<": vop.f64Lt, ">": vop.f64Gt, "<=": vop.f64Le, ">=": vop.f64Ge, "==": vop.f64Eq, "!=": vop.f64Ne, "===": vop.f64Eq, "!==": vop.f64Ne }
        : { "<": vop.f32Lt, ">": vop.f32Gt, "<=": vop.f32Le, ">=": vop.f32Ge, "==": vop.f32Eq, "!=": vop.f32Ne, "===": vop.f32Eq, "!==": vop.f32Ne };
    /** Loads the vector of f32 storage at the address on the stack plus `offset`, as lanes. */
    const loadLanes = (offset: number): void => {
        if (storage64) code.push(...simd(vop.load), 3, ...unsigned(offset));
        else if (wide) code.push(...simd(vop.load64Zero), 2, ...unsigned(offset), ...simd(vop.f64PromoteLowF32));
        else code.push(...simd(vop.load), 2, ...unsigned(offset));
    };
    /** Stores lanes, on the stack after the address, to f32 storage at that address plus `offset`. */
    const storeLanes = (offset: number): void => {
        if (storage64) code.push(...simd(vop.store), 3, ...unsigned(offset));
        else if (wide) code.push(...simd(vop.f32DemoteF64Zero), ...simd(vop.store64Lane), 2, ...unsigned(offset), 0);
        else code.push(...simd(vop.store), 2, ...unsigned(offset));
    };

    const isArithmetic = (operator: string): operator is keyof typeof arithmeticVector => operator in arithmeticVector;
    /** A value that's the same for every lane, splatted: demoted to f32 for f32 lanes, as a lane computes. */
    const emitSplat = (expression: Expression): void => {
        if (expression.kind === "number") {
            code.push(...vectorConstant(new Array<number>(4).fill(expression.value)));
            return;
        }
        emit(expression);
        if (wide) code.push(...simd(vop.f64Splat));
        else code.push(op.f32DemoteF64, ...simd(vop.f32Splat));
    };
    /** `Math` functions with a vector equivalent; `fround` is the identity in f32 and a demotion and promotion in f64. */
    const emitVectorMath = (functionName: string, count: number): void => {
        if (functionName === "min" || functionName === "max") {
            const operation = functionName === "min" ? (wide ? vop.f64Min : vop.f32Min) : (wide ? vop.f64Max : vop.f32Max);
            for (let i = 1; i < count; i++) code.push(...simd(operation));
            return;
        }
        if (functionName === "fround" && wide) return void code.push(...simd(vop.f32DemoteF64Zero), ...simd(vop.f64PromoteLowF32));
        const unary = unaryVector[functionName];
        if (unary !== undefined) code.push(...simd(unary));
    };
    const vectorMath = (functionName: string, count: number): boolean =>
        ((functionName === "min" || functionName === "max") && count > 0) || ((unaryVector[functionName] !== undefined || functionName === "fround") && count === 1);

    // ---- Across rows: four rows at a time in f32 lanes, two in f64, for programs whose columns are all dense f32. ----

    /** The mask of the enclosing `if`s, or null outside any. */
    let mask: number | null = null;
    /** With f64 lanes over four rows, the mask of the last two, `mask` holding the first two's; null otherwise. */
    let maskHigh: number | null = null;
    /**
     * In a filtered kernel's groups of rows: by block and chunk column, an i32 local set where a group of the current
     * block stamped a row, stamped once its groups are done; null outside them.
     */
    let filtered: { readonly pending: Map<number, { readonly local: number; readonly shift: number }> } | null = null;
    /**
     * Eight rows' masks from the row local, where any filter's row tick is newer than `lastRun`, as i32x4 vectors of four
     * rows each; then an `if` that runs what follows only where one of them passes, which the caller ends.
     */
    const filterEight = (): number[] => {
        const quarters = [0, 1].map(half => {
            for (let filter = 0; filter < filters; filter++) {
                code.push(op.localGet, ...unsigned(filterRowParameter(filter)), op.localGet, ...unsigned(rowLocal), op.i32Const, 2, op.i32Shl, op.i32Add);
                code.push(...simd(vop.load), 2, ...unsigned(16 * half), op.localGet, ...unsigned(newerLocal), ...simd(vop.i32Splat), ...simd(vop.i32Sub), op.i32Const, 0, ...simd(vop.i32Splat), ...simd(vop.i32GtS));
                if (filter > 0) code.push(...simd(vop.or));
            }
            const vector = scratch(v128Type);
            code.push(op.localSet, ...unsigned(vector));
            return vector;
        });
        // Eight rows none of passes are skipped whole: a branch rows mostly take the same way, where changes are dense or sparse.
        code.push(op.localGet, ...unsigned(quarters[0]), op.localGet, ...unsigned(quarters[1]), ...simd(vop.or));
        code.push(...simd(vop.anyTrue), op.if, 0x40);
        return quarters;
    };
    /** The masks of `count` rows from the `first` of eight, as vectors of rows: f32 lanes' four rows in one, f64 lanes' two rows a vector. */
    const groupMasks = (quarters: readonly number[], first: number, count: number): number[] => {
        const own = quarters[first >> 2];
        if (!wide) return [own];
        // Each row's 32-bit lane to a 64-bit one.
        return Array.from({ length: count / 2 }, (_, k) => {
            const rows = scratch(v128Type);
            code.push(op.localGet, ...unsigned(own), ...simd(((first & 3) >> 1) + k === 0 ? vop.i64ExtendLowS : vop.i64ExtendHighS), op.localSet, ...unsigned(rows));
            return rows;
        });
    };
    /** Eight rows from the row local, a group of `count` at a time by `group`, under the masks of the rows that pass. */
    const filteredEight = (count: number, group: (masks: readonly number[]) => void): void => {
        const halves = filterEight();
        for (let first = 0; first < 8; first += count) {
            if (first > 0) code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, count, op.i32Add, op.localSet, ...unsigned(rowLocal));
            group(groupMasks(halves, first, count));
        }
        code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, ...signed(-(8 - count)), op.i32Add, op.localSet, ...unsigned(rowLocal));
        code.push(op.end);
    };
    const rowsLocals: number[] = [];
    const rowsLocal = (index: number): number => rowsLocals[index] ??= scratch(v128Type);
    /** Rows a pass of the across-rows loops runs at once, which stamps cover. */
    let groupRows = 4;

    const denseAddress = (column: number): void => {
        const { view, stride, boolean, component } = columns[column];
        if (view !== storageView || stride !== leafBytes || boolean || component < 0) throw notVectorizable;
        code.push(op.localGet, ...unsigned(columnParameter(column)), op.localGet, ...unsigned(rowLocal), op.i32Const, leafBytes, op.i32Mul, op.i32Add);
    };

    const vectorTruthy = (type: Type): void => {
        if (type === "boolean") {
            code.push(...splatConstant(0), ...simd(comparisonVector["!="] ?? vop.f32Ne));
            return;
        }
        const value = scratch(v128Type);
        code.push(op.localTee, ...unsigned(value), ...splatConstant(0), ...simd(comparisonVector["!="] ?? vop.f32Ne));
        code.push(op.localGet, ...unsigned(value), op.localGet, ...unsigned(value), ...simd(comparisonVector["=="] ?? vop.f32Eq), ...simd(vop.and));
    };
    /** A lane mask as a value: 1 where set, 0 elsewhere. */
    const maskValue = (): void => {
        code.push(...splatConstant(1), ...simd(vop.and));
    };

    const rowsEmit = (expression: Expression): void => {
        switch (expression.kind) {
            case "number": code.push(...splatConstant(expression.value)); return;
            case "boolean": code.push(...splatConstant(expression.value ? 1 : 0)); return;
            case "local": code.push(op.localGet, ...unsigned(rowsLocal(expression.local))); return;
            case "resource": case "args": case "shared": return emitSplat(expression);
            case "column":
                denseAddress(expression.column);
                loadLanes(columns[expression.column].offset);
                return;
            case "unary":
                rowsEmit(expression.operand);
                if (expression.operator === "-") code.push(...simd(negateVector));
                else if (expression.operator === "!") {
                    vectorTruthy(typeOf(expression.operand));
                    code.push(...simd(vop.not));
                    maskValue();
                }
                else if (expression.operator === "~") throw notVectorizable;
                return;
            case "binary": {
                const { operator, left, right } = expression;
                if (operator === "===" || operator === "!==") {
                    const leftType = typeOf(left);
                    const rightType = typeOf(right);
                    if (leftType === "mixed" || rightType === "mixed") throw unsupported("it compares with === or !== a value that may be a boolean or a number");
                    if (leftType !== rightType) {
                        code.push(...splatConstant(operator === "===" ? 0 : 1));
                        return;
                    }
                }
                const comparison = comparisonVector[operator];
                if (!isArithmetic(operator) && comparison === undefined) throw notVectorizable;
                rowsEmit(left);
                rowsEmit(right);
                if (isArithmetic(operator)) code.push(...simd(arithmeticVector[operator]));
                else if (comparison !== undefined) {
                    code.push(...simd(comparison));
                    maskValue();
                }
                return;
            }
            case "logical": {
                const value = scratch(v128Type);
                rowsEmit(expression.left);
                code.push(op.localSet, ...unsigned(value));
                // bitselect(a, b, m) takes a where m is set.
                if (expression.operator === "&&") {
                    rowsEmit(expression.right);
                    code.push(op.localGet, ...unsigned(value));
                }
                else {
                    code.push(op.localGet, ...unsigned(value));
                    rowsEmit(expression.right);
                }
                code.push(op.localGet, ...unsigned(value));
                vectorTruthy(typeOf(expression.left));
                code.push(...simd(vop.bitselect));
                return;
            }
            case "conditional":
                rowsEmit(expression.consequent);
                rowsEmit(expression.alternate);
                rowsEmit(expression.test);
                vectorTruthy(typeOf(expression.test));
                code.push(...simd(vop.bitselect));
                return;
            case "math":
                if (!vectorMath(expression.name, expression.arguments.length)) throw notVectorizable;
                for (const parameter of expression.arguments) rowsEmit(parameter);
                emitVectorMath(expression.name, expression.arguments.length);
                return;
            case "found": case "lookupLeaf": case "lookupHas": case "lookupTruthy": case "upFound": case "upLeaf": case "listLength": case "listChanged": case "rowLeaf": case "rowEntity": case "resourceElement": throw notVectorizable;
        }
    };

    /** Under a mask, keeps the old value (left on the stack below the new one) where the mask is clear. */
    const blend = (): void => {
        if (mask === null) return;
        code.push(op.localGet, ...unsigned(mask), ...simd(vop.bitselect));
    };

    const rowsStatement = (current: Statement): void => {
        switch (current.kind) {
            case "set": {
                const target = rowsLocal(current.local);
                rowsEmit(current.value);
                if (mask !== null) {
                    code.push(op.localGet, ...unsigned(target));
                    blend();
                }
                code.push(op.localSet, ...unsigned(target));
                return;
            }
            case "store": {
                const value = scratch(v128Type);
                rowsEmit(current.value);
                if (mask !== null) {
                    rowsEmit({ kind: "column", column: current.column });
                    blend();
                }
                code.push(op.localSet, ...unsigned(value));
                denseAddress(current.column);
                code.push(op.localGet, ...unsigned(value));
                storeLanes(columns[current.column].offset);
                return;
            }
            case "stamp": {
                // Ticks are dense u32: f32 lanes' four rows are an i32x4 store, f64 lanes' two rows an i64 lane store;
                // a chunk column stays when its row column is muted.
                if (columns[current.column].muted !== true) {
                    const address = (): void => { code.push(op.localGet, ...unsigned(columnParameter(current.column)), op.localGet, ...unsigned(rowLocal), op.i32Const, 2, op.i32Shl, op.i32Add); };
                    if (groupRows === 4) {
                        address();
                        code.push(op.localGet, ...unsigned(tickLocal), ...simd(vop.i32Splat));
                        if (mask !== null) {
                            address();
                            code.push(...simd(vop.load), 2, 0);
                            // f64 lanes' masks are a 64-bit lane per row, narrowed to one 32-bit lane each.
                            if (wide) code.push(op.localGet, ...unsigned(mask), op.localGet, ...unsigned(maskHigh ?? mask), ...simd(vop.shuffle), 0, 1, 2, 3, 8, 9, 10, 11, 16, 17, 18, 19, 24, 25, 26, 27);
                            else code.push(op.localGet, ...unsigned(mask));
                            code.push(...simd(vop.bitselect));
                        }
                        code.push(...simd(vop.store), 2, 0);
                    }
                    else {
                        address();
                        code.push(op.localGet, ...unsigned(tickLocal), ...simd(vop.i32Splat));
                        if (mask !== null) {
                            address();
                            code.push(...simd(vop.load64Zero), 3, 0);
                            code.push(op.localGet, ...unsigned(mask), op.localGet, ...unsigned(mask), ...simd(vop.shuffle), 0, 1, 2, 3, 8, 9, 10, 11, 0, 1, 2, 3, 8, 9, 10, 11);
                            code.push(...simd(vop.bitselect));
                        }
                        code.push(...simd(vop.store64Lane), 3, 0, 0);
                    }
                }
                // Under a filter, groups lie in one block, whose block and chunk are stamped once the block's groups are
                // done, if any lane stamped.
                if (filtered !== null && mask !== null) {
                    for (const [dense, shift] of [[current.blocks, blockShift], [current.chunks, chunkShift]] as const) {
                        if (columns[dense].muted === true) continue;
                        let pending = filtered.pending.get(dense);
                        if (pending === undefined) filtered.pending.set(dense, pending = { local: scratch(i32Type), shift });
                        code.push(op.localGet, ...unsigned(pending.local), op.localGet, ...unsigned(mask));
                        if (maskHigh !== null) code.push(op.localGet, ...unsigned(maskHigh), ...simd(vop.or));
                        code.push(...simd(vop.anyTrue), op.i32Or, op.localSet, ...unsigned(pending.local));
                    }
                    return;
                }
                // The group may straddle two chunks or blocks. Under a mask this can stamp one no lane changed, which only costs a scan.
                stampDense(current.blocks, blockShift, 0);
                stampDense(current.blocks, blockShift, groupRows - 1);
                stampDense(current.chunks, chunkShift, 0);
                stampDense(current.chunks, chunkShift, groupRows - 1);
                return;
            }
            case "if": {
                const test = scratch(v128Type);
                rowsEmit(current.test);
                vectorTruthy(typeOf(current.test));
                code.push(op.localSet, ...unsigned(test));
                const outer = mask;
                const branch = (statements: readonly Statement[], negate: boolean): void => {
                    if (statements.length === 0) return;
                    const inner = scratch(v128Type);
                    if (outer === null) {
                        code.push(op.localGet, ...unsigned(test));
                        if (negate) code.push(...simd(vop.not));
                    }
                    else {
                        code.push(op.localGet, ...unsigned(outer), op.localGet, ...unsigned(test), ...simd(negate ? vop.andNot : vop.and));
                    }
                    code.push(op.localSet, ...unsigned(inner));
                    mask = inner;
                    for (const statement of statements) rowsStatement(statement);
                    mask = outer;
                };
                branch(current.consequent, false);
                branch(current.alternate, true);
                return;
            }
            default: throw notVectorizable;
        }
    };

    /** Rows from `start` in groups of a vector's lanes, up to the last whole group; leaves the row local at the first row not done. */
    const rowsLoop = (): void => {
        groupRows = vectorLanes;
        const vectorEnd = scratch(i32Type);
        code.push(op.localGet, 1, op.localGet, 0, op.i32Sub, op.i32Const, ...signed(-groupRows), op.i32And, op.localGet, 0, op.i32Add, op.localSet, ...unsigned(vectorEnd));
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(op.localGet, ...unsigned(rowLocal), op.localGet, ...unsigned(vectorEnd), op.i32GeS, op.brIf, 1);
        mask = null;
        rowsGroup();
        code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, ...signed(groupRows), op.i32Add, op.localSet, ...unsigned(rowLocal), op.br, 0);
        code.push(op.end, op.end);
    };
    /** One group of a vector's lanes of rows, from the row local, under `mask` if any. */
    const rowsGroup = (): void => {
        for (const current of program.body) rowsStatement(current);
    };

    // ---- Interleaved: four rows at a time, for programs over components of any layout. The 32-bit integer leaves a ----
    // component holds within 16 bytes are a span: each row's are one load, transposed into a vector per leaf, and back.
    // Integer and boolean values compute in i32 lanes; the rest, one lane at a time, as the scalar path does.

    /**
     * A component's 32-bit leaves within 16 bytes from `base`, by column and its lane. A packed span's elements are 4 or 8
     * bytes, so its four rows are one or two whole vectors, loaded and stored as they lie; its lanes are words of the element.
     */
    type Span = { readonly base: number; readonly stride: number; readonly owner: number; readonly lanes: ReadonlyMap<number, number>; readonly whole: boolean; readonly packed: boolean };

    /** Byte shuffles of two vectors' 32-bit lanes: low or high halves interleaved, and low or high 64 bits joined. */
    const interleaveLow = [0, 1, 2, 3, 16, 17, 18, 19, 4, 5, 6, 7, 20, 21, 22, 23];
    const interleaveHigh = [8, 9, 10, 11, 24, 25, 26, 27, 12, 13, 14, 15, 28, 29, 30, 31];
    const joinLow = [0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23];
    const joinHigh = [8, 9, 10, 11, 12, 13, 14, 15, 24, 25, 26, 27, 28, 29, 30, 31];
    /** Into `into`, the 4x4 transpose of the 32-bit lanes of `from`: lane `j` of vector `i` becomes lane `i` of vector `j`. */
    const transpose = (from: readonly number[], into: readonly number[]): void => {
        const shuffle = (pattern: readonly number[], a: number, b: number, target: number): void => {
            code.push(op.localGet, ...unsigned(a), op.localGet, ...unsigned(b), ...simd(vop.shuffle), ...pattern, op.localSet, ...unsigned(target));
        };
        const halves = [scratch(v128Type), scratch(v128Type), scratch(v128Type), scratch(v128Type)];
        shuffle(interleaveLow, from[0], from[1], halves[0]);
        shuffle(interleaveHigh, from[0], from[1], halves[1]);
        shuffle(interleaveLow, from[2], from[3], halves[2]);
        shuffle(interleaveHigh, from[2], from[3], halves[3]);
        shuffle(joinLow, halves[0], halves[2], into[0]);
        shuffle(joinHigh, halves[0], halves[2], into[1]);
        shuffle(joinLow, halves[1], halves[3], into[2]);
        shuffle(joinHigh, halves[1], halves[3], into[3]);
    };

    /**
     * Leaves the vector whose lane `k` is word `sources[k][1]` of the v128 local `sources[k][0]`, of at most three locals:
     * a shuffle of the first two, and of that and the third. Returns how many shuffles it took.
     */
    const selectWords = (sources: readonly (readonly [number, number])[]): number => {
        const vectors = [...new Set(sources.map(([vector]) => vector))];
        const bytes = (word: number, high: boolean): number[] => [0, 1, 2, 3].map(byte => (high ? 16 : 0) + 4 * word + byte);
        const [first = 0, second = first, third] = vectors;
        if (vectors.length === 1 && sources.every(([, word], k) => word === k)) {
            code.push(op.localGet, ...unsigned(first));
            return 0;
        }
        code.push(op.localGet, ...unsigned(first), op.localGet, ...unsigned(second), ...simd(vop.shuffle),
            ...sources.flatMap(([vector, word]) => vector === third ? bytes(0, false) : bytes(word, vector !== first)));
        if (third === undefined) return 1;
        code.push(op.localGet, ...unsigned(third), ...simd(vop.shuffle), ...sources.flatMap(([vector, word], k) => vector === third ? bytes(word, true) : bytes(k, false)));
        return 2;
    };
    /** Of a packed span's vectors, where word `word` of row `row`'s element lies: its vector and lane. */
    const packedWord = (span: Span, rows: readonly number[], row: number, word: number): readonly [number, number] => {
        const at = row * (span.stride / 4) + word;
        return [rows[at >> 2] ?? 0, at & 3];
    };

    /** The program's stores, by column. */
    const storedColumns = (statements: readonly Statement[], stored: Set<number>): Set<number> => {
        for (const statement of statements) {
            if (statement.kind === "store") stored.add(statement.column);
            else if (statement.kind === "if") { storedColumns(statement.consequent, stored); storedColumns(statement.alternate, stored); }
        }
        return stored;
    };

    /**
     * The spans of the columns statements use: from each component's lowest 32-bit integer or f32 leaf, those starting within
     * 16 bytes of it, then from the next; a span of one leaf costs more than it saves, but in a packed span. A span
     * stores its rows whole when its 16 bytes, or a packed span's elements, are inside the element and no column outside
     * it stores into them.
     */
    const planSpans = (used: ReadonlySet<number>, stored: ReadonlySet<number>): readonly Span[] => {
        const byComponent = new Map<string, number[]>();
        for (const column of used) {
            const { component, stride, view, boolean } = columns[column];
            if (component < 0 || boolean || (view !== "i32" && view !== "u32" && view !== "f32")) continue;
            const key = `${component}:${stride}`;
            byComponent.set(key, [...byComponent.get(key) ?? [], column]);
        }
        const spans: Span[] = [];
        for (const members of byComponent.values()) {
            members.sort((a, b) => columns[a].offset - columns[b].offset);
            const { component, stride } = columns[members[0]];
            // A 12-byte element's words take shuffles engines run as table lookups, so a packed span of them is only a lone
            // leaf read, which it saves gathering.
            if (stride === 4 || stride === 8 || (stride === 12 && members.length === 1 && !stored.has(members[0]))) {
                const overlapping = [...stored].some(column => !members.includes(column) && columns[column].component === component && columns[column].stride === stride);
                spans.push({ base: 0, stride, owner: members[0], lanes: new Map(members.map(column => [column, columns[column].offset / 4])), whole: !overlapping, packed: true });
                continue;
            }
            for (let first = 0; first < members.length;) {
                const base = columns[members[first]].offset;
                let next = first;
                while (next < members.length && columns[members[next]].offset < base + 16) next++;
                const inside = members.slice(first, next);
                first = next;
                if (inside.length < 2) continue;
                const { component, stride } = columns[inside[0]];
                const overlapping = [...stored].some(column => !inside.includes(column) && columns[column].component === component
                    && columns[column].offset < base + 16 && columns[column].offset + bytesOf(columns[column].view) > base);
                // Past the element, a row's 16 bytes are the next row's, which it stores after, in order, so they may be
                // stored as loaded where nothing else stores into the component; the last row stores its own alone.
                const alone = ![...stored].some(column => !inside.includes(column) && columns[column].component === component);
                const whole = base + 16 <= stride ? !overlapping : alone && (stride - base) % 4 === 0;
                spans.push({ base, stride, owner: inside[0], lanes: new Map(inside.map(column => [column, (columns[column].offset - base) / 4])), whole, packed: false });
            }
        }
        return spans;
    };

    /** Lane `k`'s mask of the enclosing `if`s, as an i32 that's nonzero where it's set. */
    const maskLane = (k: number): void => {
        code.push(op.localGet, ...unsigned(mask ?? 0), ...simd(vop.i32ExtractLane), k);
    };

    /** The nodes of an expression, each an operation a row computes, a remainder eight: a division, or the multiply standing for one. */
    const size = (expression: Expression): number => {
        switch (expression.kind) {
            case "unary": return 1 + size(expression.operand);
            case "binary": case "logical": return (expression.operator === "%" ? 8 : 1) + size(expression.left) + size(expression.right);
            case "conditional": return 1 + size(expression.test) + size(expression.consequent) + size(expression.alternate);
            case "math": return expression.arguments.reduce((total, argument) => total + size(argument), 1);
            default: return 1;
        }
    };
    /**
     * The operations of statements, each store and assignment one, and an element store ten more: its bounds check, and
     * the load and select that make it branch-free.
     */
    const statementsSize = (statements: readonly Statement[]): number => statements.reduce((total, statement) => {
        switch (statement.kind) {
            case "set": case "store": return total + 1 + size(statement.value);
            case "resourceStore": return total + 11 + size(statement.element) + size(statement.value);
            case "if": return total + size(statement.test) + statementsSize(statement.consequent) + statementsSize(statement.alternate);
            default: return total + 1;
        }
    }, 0);
    /**
     * The operations a group of the interleaved loop spends, counted as it's generated: a vector operation each, an
     * expression computed a lane at a time its nodes four times, and each span's loads, shuffles and stores.
     */
    const work = { spent: 0 };

    /**
     * Whether `integerVector` computes an expression's value across the lanes itself, rather than a lane at a time: then a
     * store of it goes from the vector, and otherwise a lane at a time, each lane's straight from its scalar.
     */
    const vectorizes = (expression: Expression): boolean => {
        if (hoisted.has(expression) || rowIndependent(expression) || typeOf(expression) === "boolean") return true;
        switch (expression.kind) {
            case "local": return (vectorLocals[expression.local] ?? -1) >= 0 && (floatLocals[expression.local] !== true || (guarded.get(expression.local) ?? Infinity) < 2 ** 31);
            case "column": return columns[expression.column].view !== "f32" && (vectorRegisters.has(expression.column) || gatherable(expression.column));
            case "unary":
                return expression.operator === "~" || (expression.operator === "+" && integerKind(expression) !== null)
                    || (expression.operator === "-" && exactInteger(expression) && typeOf(expression.operand) !== "boolean");
            case "binary": {
                const { operator, left, right } = expression;
                if (operator in bitwiseVector) return !(operator === "<<" || operator === ">>" || operator === ">>>") || rowIndependent(right);
                if (constantRemainder(expression) !== null) return true;
                return (operator === "+" || operator === "-" || operator === "*") && exactInteger(expression) && typeOf(left) !== "boolean" && typeOf(right) !== "boolean";
            }
            case "math":
                return expression.name === "imul" || ((expression.name === "min" || expression.name === "max") && expression.arguments.length > 0
                    && (expression.arguments.every(signedInteger) || expression.arguments.every(unsignedInteger)));
            case "conditional": return integerKind(expression) !== null || (exactInteger(expression.consequent) && exactInteger(expression.alternate));
            default: return false;
        }
    };
    /** Whether a column outside every span is gathered into a register when vectors read it: an integer one, not a boolean. */
    /** Whether a column's rows are 8 or 16-bit integers next to each other, its component's only leaf. */
    const denseNarrow = (column: number): boolean => {
        const { view, stride, boolean } = columns[column];
        return !boolean && isNarrow(view) && stride === bytesOf(view) && !registers.has(column);
    };
    const gatherable = (column: number): boolean => {
        const { view, boolean, component } = columns[column];
        return component >= 0 && !boolean && integerView(view);
    };
    /**
     * Loads a column's four rows into a register, a lane at a time, which reads and stores of it in the group use after:
     * the interleaved loop runs straight through a group, so where it's loaded comes before every later use.
     */
    const gather = (column: number): number => {
        const register = scratch(v128Type);
        work.spent += denseNarrow(column) ? 2 : 8;
        if (denseNarrow(column)) {
            // The four rows' 8 or 16-bit integers are next to each other: one load, extended to 32 bits as they're signed.
            const { view } = columns[column];
            const signed = isSigned(view);
            address(column);
            if (bytesOf(view) === 1) {
                code.push(...simd(vop.load32Zero), 0, ...unsigned(columnOffset(column)));
                code.push(...simd(signed ? vop.i16x8ExtendLowI8x16S : vop.i16x8ExtendLowI8x16U));
            }
            else code.push(...simd(vop.load64Zero), 0, ...unsigned(columnOffset(column)));
            code.push(...simd(signed ? vop.i32x4ExtendLowI16x8S : vop.i32x4ExtendLowI16x8U));
        }
        else byLane(() => emitInteger({ kind: "column", column }));
        code.push(op.localSet, ...unsigned(register));
        vectorRegisters.set(column, register);
        return register;
    };

    /** Leaves the vector of an i32 computed one lane at a time, each lane's by `each` in that lane's row. */
    const byLane = (each: () => void): void => {
        code.push(...simd(vop.const), ...new Array<number>(16).fill(0));
        for (let k = 0; k < 4; k++) {
            lane = k;
            each();
            lane = null;
            code.push(...simd(vop.i32ReplaceLane), k);
        }
    };

    /** The i32x4 comparisons by operator, signed and unsigned. */
    const signedVector: { readonly [operator: string]: number } = { "<": vop.i32LtS, ">": vop.i32GtS, "<=": vop.i32LeS, ">=": vop.i32GeS, "==": vop.i32Eq, "!=": vop.i32Ne, "===": vop.i32Eq, "!==": vop.i32Ne };
    const unsignedVector: { readonly [operator: string]: number } = { "<": vop.i32LtU, ">": vop.i32GtU, "<=": vop.i32LeU, ">=": vop.i32GeU, "==": vop.i32Eq, "!=": vop.i32Ne, "===": vop.i32Eq, "!==": vop.i32Ne };
    const bitwiseVector: { readonly [operator: string]: number } = { "&": vop.and, "|": vop.or, "^": vop.xor, "<<": vop.i32Shl, ">>": vop.i32ShrS, ">>>": vop.i32ShrU };

    /** The f32x4 comparisons by operator: numbers compare as JS's do, NaN unequal to all. */
    const floatComparisons: { readonly [operator: string]: number } = { "<": vop.f32Lt, ">": vop.f32Gt, "<=": vop.f32Le, ">=": vop.f32Ge, "==": vop.f32Eq, "!=": vop.f32Ne, "===": vop.f32Eq, "!==": vop.f32Ne };
    /**
     * Whether a number computes in f32 lanes: an f32's exactly, as f32 fields, literals an f32 holds, locals held as f32
     * lanes, and their roundings, absolute values, negations and choices are; and at storage precision, rounding each step
     * to f32, their sums, differences, products, quotients, square roots, least and greatest.
     */
    const floatExact = (expression: Expression): boolean => {
        if (storagePrecision && expression.kind === "binary" && (expression.operator === "+" || expression.operator === "-" || expression.operator === "*" || expression.operator === "/")) {
            return floatExact(expression.left) && floatExact(expression.right);
        }
        if (storagePrecision && expression.kind === "math" && (expression.name === "sqrt" || ((expression.name === "min" || expression.name === "max") && expression.arguments.length > 0))) {
            return expression.arguments.every(floatExact);
        }
        switch (expression.kind) {
            case "number": return Object.is(Math.fround(expression.value), expression.value) || Number.isNaN(expression.value);
            case "column": return columns[expression.column].view === "f32" && !columns[expression.column].boolean;
            case "local": return floatLocals[expression.local] === true;
            case "unary": return expression.operator === "-" && floatExact(expression.operand);
            case "math": {
                const [only] = expression.arguments;
                return ["trunc", "floor", "ceil", "abs", "fround"].includes(expression.name) && expression.arguments.length === 1 && only !== undefined && floatExact(only);
            }
            case "conditional": return floatExact(expression.consequent) && floatExact(expression.alternate);
            default: return false;
        }
    };
    /** Leaves the f32 lanes of a number computed one lane at a time, each lane's f64 by `each` in that lane's row, demoted. */
    const floatLanes = (each: () => void): void => {
        code.push(...simd(vop.const), ...new Array<number>(16).fill(0));
        for (let k = 0; k < 4; k++) {
            lane = k;
            each();
            lane = null;
            code.push(op.f32DemoteF64, ...simd(vop.f32ReplaceLane), k);
        }
    };
    /** Leaves, for each of the four rows, an f32-exact number as f32 lanes. */
    const floatVector = (expression: Expression): void => {
        work.spent++;
        if (expression.kind === "number") {
            code.push(...simd(vop.const), ...[0, 1, 2, 3].flatMap(() => float32(expression.value)));
            return;
        }
        if (hoisted.has(expression) || rowIndependent(expression)) {
            invariantVector(`f32 ${JSON.stringify(expression)}`, () => {
                emit(expression);
                code.push(op.f32DemoteF64, ...simd(vop.f32Splat));
            });
            return;
        }
        switch (expression.kind) {
            case "local": {
                const vector = vectorLocals[expression.local] ?? -1;
                if (vector < 0 || floatLocals[expression.local] !== true) break;
                code.push(op.localGet, ...unsigned(vector));
                return;
            }
            case "column": {
                const vector = spanned.has(expression.column) ? vectorRegisters.get(expression.column) : undefined;
                if (vector === undefined) break;
                code.push(op.localGet, ...unsigned(vector));
                return;
            }
            case "unary":
                floatVector(expression.operand);
                code.push(...simd(vop.f32Neg));
                return;
            case "binary": {
                const operation = { "+": vop.f32Add, "-": vop.f32Sub, "*": vop.f32Mul, "/": vop.f32Div }[expression.operator as string];
                if (operation === undefined || !floatExact(expression)) break;
                floatVector(expression.left);
                floatVector(expression.right);
                code.push(...simd(operation));
                return;
            }
            case "math": {
                if ((expression.name === "min" || expression.name === "max" || expression.name === "sqrt") && floatExact(expression)) {
                    const [first, ...rest] = expression.arguments;
                    if (first === undefined) break;
                    floatVector(first);
                    if (expression.name === "sqrt") code.push(...simd(vop.f32Sqrt));
                    for (const argument of rest) {
                        floatVector(argument);
                        code.push(...simd(expression.name === "min" ? vop.f32Min : vop.f32Max));
                    }
                    return;
                }
                const [only] = expression.arguments;
                const operation = expression.name === "trunc" ? vop.f32Trunc : expression.name === "floor" ? vop.f32Floor : expression.name === "ceil" ? vop.f32Ceil : expression.name === "abs" ? vop.f32Abs : null;
                if (only === undefined) break;
                floatVector(only);
                if (operation !== null) code.push(...simd(operation));
                return;
            }
            case "conditional":
                floatVector(expression.consequent);
                floatVector(expression.alternate);
                maskVector(expression.test);
                code.push(...simd(vop.bitselect));
                return;
            default: break;
        }
        work.spent += 4 * size(expression);
        floatLanes(() => emit(expression));
    };

    /** Leaves, for each of the four rows, the JS `ToInt32` of an expression's value, as `emitInteger` does for one. */

    const integerVector = (expression: Expression): void => {
        work.spent++;
        if (expression.kind === "number") {
            // `| 0` is JS's ToInt32, as `emitInteger` computes it.
            const bytes = new Uint8Array(new Int32Array(4).fill(expression.value | 0).buffer);
            code.push(...simd(vop.const), ...bytes);
            return;
        }
        if (hoisted.has(expression) || rowIndependent(expression)) {
            invariantVector(`i32 ${JSON.stringify(expression)}`, () => {
                emitInteger(expression);
                code.push(...simd(vop.i32Splat));
            });
            return;
        }
        const kind = integerKind(expression) ?? null;
        switch (expression.kind) {
            case "local": {
                const vector = vectorLocals[expression.local] ?? -1;
                if (vector < 0) break;
                if (floatLocals[expression.local] === true) {
                    // An f32 a test proves an integer within i32 truncates exactly.
                    if ((guarded.get(expression.local) ?? Infinity) >= 2 ** 31) break;
                    code.push(op.localGet, ...unsigned(vector), ...simd(vop.i32TruncSatF32S));
                    return;
                }
                code.push(op.localGet, ...unsigned(vector));
                // A boolean's mask of -1 is its 1.
                if (booleanLocals[expression.local]) code.push(...simd(vop.i32Neg));
                return;
            }
            case "column": {
                if (columns[expression.column].view === "f32") break;
                const vector = vectorRegisters.get(expression.column) ?? (gatherable(expression.column) ? gather(expression.column) : undefined);
                if (vector === undefined) break;
                code.push(op.localGet, ...unsigned(vector));
                return;
            }
            case "unary":
                if (expression.operator === "~") {
                    integerVector(expression.operand);
                    code.push(...simd(vop.not));
                    return;
                }
                if (expression.operator === "+" && kind !== null) return integerVector(expression.operand);
                // An exact integer's negation's ToInt32 is its ToInt32's, negated modulo 2^32.
                if (expression.operator === "-" && exactInteger(expression) && typeOf(expression.operand) !== "boolean") {
                    integerVector(expression.operand);
                    code.push(...simd(vop.i32Neg));
                    return;
                }
                break;
            case "binary": {
                const { operator, left, right } = expression;
                if (identityOf(expression)) return integerVector(left);
                const shift = operator === "<<" || operator === ">>" || operator === ">>>";
                if (operator in bitwiseVector && (!shift || rowIndependent(right))) {
                    integerVector(left);
                    // A shift takes one count for every lane, modulo 32 as JS's is.
                    if (shift) emitInteger(right);
                    else integerVector(right);
                    code.push(...simd(bitwiseVector[operator]));
                    return;
                }
                if ((operator === "+" || operator === "-" || operator === "*") && exactInteger(expression) && typeOf(left) !== "boolean" && typeOf(right) !== "boolean") {
                    integerVector(left);
                    integerVector(right);
                    code.push(...simd(operator === "+" ? vop.i32Add : operator === "-" ? vop.i32Sub : vop.i32Mul));
                    return;
                }
                const remainder = constantRemainder(expression);
                if (remainder !== null) {
                    integerVector(left);
                    remainderVector(remainder);
                    return;
                }
                break;
            }
            case "math": {
                const { name, arguments: parameters } = expression;
                if (name === "imul") {
                    integerVector(parameters[0] ?? { kind: "number", value: 0 });
                    integerVector(parameters[1] ?? { kind: "number", value: 0 });
                    code.push(...simd(vop.i32Mul));
                    return;
                }
                // The least or greatest of integers one 32-bit kind holds is one of them, its own ToInt32.
                const signed = parameters.every(signedInteger);
                if ((name === "min" || name === "max") && parameters.length > 0 && (signed || parameters.every(unsignedInteger))) {
                    integerVector(parameters[0]);
                    for (const parameter of parameters.slice(1)) {
                        integerVector(parameter);
                        code.push(...simd(name === "min" ? (signed ? vop.i32MinS : vop.i32MinU) : (signed ? vop.i32MaxS : vop.i32MaxU)));
                    }
                    return;
                }
                break;
            }
            case "conditional":
                if (kind === null && !(exactInteger(expression.consequent) && exactInteger(expression.alternate))) break;
                integerVector(expression.consequent);
                integerVector(expression.alternate);
                maskVector(expression.test);
                code.push(...simd(vop.bitselect));
                return;
            default: break;
        }
        if (typeOf(expression) === "boolean") {
            maskVector(expression);
            code.push(...simd(vop.i32Neg));
            return;
        }
        work.spent += 4 * size(expression);
        byLane(() => emitInteger(expression));
    };

    /** Leaves, for each of the four rows, whether an expression's value is truthy, as a lane mask: -1 where it is. */
    /**
     * Replaces the four i32 lanes on the stack with their remainders by a constant divisor, as `emitRemainder` gives one:
     * the multiply-highs from 64-bit products of the lanes' halves.
     */
    const remainderVector = ({ divisor, unsigned: isUnsigned }: { readonly divisor: number; readonly unsigned: boolean }): void => {
        const dividends = scratch(v128Type);
        const quotients = scratch(v128Type);
        work.spent += 7;
        const magic = isUnsigned ? unsignedMagic(divisor) : signedMagic(divisor);
        if (magic === null) throw new Error("A remainder by a divisor without a multiplier.");
        const { multiplier, shift } = magic;
        // Each 64-bit product's high word, lanes in order.
        const highWords = [4, 5, 6, 7, 12, 13, 14, 15, 20, 21, 22, 23, 28, 29, 30, 31];
        code.push(op.localSet, ...unsigned(dividends));
        for (const half of isUnsigned ? [vop.i64x2ExtmulLowI32x4U, vop.i64x2ExtmulHighI32x4U] : [vop.i64x2ExtmulLowI32x4S, vop.i64x2ExtmulHighI32x4S]) {
            code.push(op.localGet, ...unsigned(dividends), ...integerConstant(multiplier | 0), ...simd(half));
        }
        code.push(...simd(vop.shuffle), ...highWords);
        if (isUnsigned) {
            if (shift > 32) code.push(op.i32Const, ...signed(shift - 32), ...simd(vop.i32ShrU));
        }
        else {
            if (multiplier < 0) code.push(op.localGet, ...unsigned(dividends), ...simd(vop.i32Add));
            if (shift > 0) code.push(op.i32Const, ...signed(shift), ...simd(vop.i32ShrS));
            code.push(op.localGet, ...unsigned(dividends), op.i32Const, 31, ...simd(vop.i32ShrU), ...simd(vop.i32Add));
        }
        code.push(op.localSet, ...unsigned(quotients), op.localGet, ...unsigned(dividends), op.localGet, ...unsigned(quotients), ...integerConstant(divisor), ...simd(vop.i32Mul), ...simd(vop.i32Sub));
    };
    /** The vector of four i32 lanes of `value`. */
    const integerConstant = (value: number): number[] => [...simd(vop.const), ...new Uint8Array(new Int32Array(4).fill(value).buffer)];
    /**
     * A conjunction's mask, where it bounds f32 vector locals whole when finite on both sides by integers: each such
     * local's bounds one unsigned compare of its i32 lanes, which saturate past the i32 range, and NaN, which truncates
     * to 0, failing them; the conjunction's other terms as they are. Returns false, emitting nothing, where none is.
     */
    const wholeRangesMask = (expression: Expression): boolean => {
        const terms: Expression[] = [];
        const flatten = (node: Expression): void => {
            if (node.kind === "logical" && node.operator === "&&") {
                flatten(node.left);
                flatten(node.right);
            }
            else terms.push(node);
        };
        flatten(expression);
        const bounds = new Map<number, { low: number; high: number; readonly terms: Expression[] }>();
        const flips: { readonly [operator: string]: string } = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
        for (const term of terms) {
            if (term.kind !== "binary" || !(term.operator in flips)) continue;
            const [own, other, flipped] = term.left.kind === "local" ? [term.left, term.right, false] : [term.right, term.left, true];
            if (own.kind !== "local" || other.kind !== "number" || !Number.isFinite(other.value)) continue;
            if (floatLocals[own.local] !== true || (vectorLocals[own.local] ?? -1) < 0 || !wholeWhenFinite[own.local]) continue;
            const operator = flipped ? flips[term.operator] : term.operator;
            const { value } = other;
            const entry = bounds.get(own.local) ?? { low: -Infinity, high: Infinity, terms: [] };
            if (operator === "<") entry.high = Math.min(entry.high, Math.ceil(value) - 1);
            if (operator === "<=") entry.high = Math.min(entry.high, Math.floor(value));
            if (operator === ">") entry.low = Math.max(entry.low, Math.floor(value) + 1);
            if (operator === ">=") entry.low = Math.max(entry.low, Math.ceil(value));
            entry.terms.push(term);
            bounds.set(own.local, entry);
        }
        const ranged = [...bounds].filter(([, { low, high }]) => low > -(2 ** 31) && high < 2 ** 31 - 1 && low <= high);
        if (ranged.length === 0) return false;
        const covered = new Set(ranged.flatMap(([, { terms: own }]) => own));
        let first = true;
        const and = (): void => {
            if (!first) code.push(...simd(vop.and));
            first = false;
        };
        for (const [local, { low, high }] of ranged) {
            const vector = unsigned(vectorLocals[local] ?? 0);
            work.spent += 4;
            code.push(op.localGet, ...vector, ...simd(vop.i32TruncSatF32S));
            if (low !== 0) code.push(...integerConstant(low), ...simd(vop.i32Sub));
            code.push(...integerConstant(high - low + 1), ...simd(vop.i32LtU));
            if (low <= 0 && high >= 0) code.push(op.localGet, ...vector, op.localGet, ...vector, ...simd(vop.f32Eq), ...simd(vop.and));
            and();
        }
        for (const term of terms) {
            if (covered.has(term)) continue;
            maskVector(term);
            and();
        }
        return true;
    };

    const maskVector = (expression: Expression): void => {
        work.spent++;
        if (hoisted.has(expression) || rowIndependent(expression)) {
            invariantVector(`mask ${JSON.stringify(expression)}`, () => {
                emitCondition(expression);
                code.push(...simd(vop.i32Splat), ...simd(vop.i32Neg));
            });
            return;
        }
        switch (expression.kind) {
            case "local": {
                const vector = vectorLocals[expression.local] ?? -1;
                if (vector < 0 || !booleanLocals[expression.local]) break;
                code.push(op.localGet, ...unsigned(vector));
                return;
            }
            case "binary": {
                const { operator, left, right } = expression;
                if (!(operator in signedVector)) break;
                const leftType = typeOf(left);
                const rightType = typeOf(right);
                const strict = operator === "===" || operator === "!==";
                // A boolean never strictly equals a number.
                if (strict && leftType !== rightType && leftType !== "mixed" && rightType !== "mixed") {
                    code.push(...simd(vop.const), ...new Array<number>(16).fill(operator === "===" ? 0 : 0xff));
                    return;
                }
                if (leftType === "number" && rightType === "number" && exactInteger(left) && exactInteger(right)) {
                    const signed = signedInteger(left) && signedInteger(right);
                    if (!signed && !(unsignedInteger(left) && unsignedInteger(right))) break;
                    integerVector(left);
                    integerVector(right);
                    code.push(...simd((signed ? signedVector : unsignedVector)[operator]));
                    return;
                }
                if (leftType === "number" && rightType === "number" && floatExact(left) && floatExact(right)) {
                    floatVector(left);
                    floatVector(right);
                    code.push(...simd(floatComparisons[operator]));
                    return;
                }
                if (leftType === "boolean" && rightType === "boolean" && (operator === "==" || operator === "!=" || strict)) {
                    maskVector(left);
                    maskVector(right);
                    code.push(...simd(operator === "==" || operator === "===" ? vop.i32Eq : vop.i32Ne));
                    return;
                }
                break;
            }
            case "unary":
                if (expression.operator !== "!") break;
                maskVector(expression.operand);
                code.push(...simd(vop.not));
                return;
            // Both sides are pure, so both are computed; the value's truthiness is theirs combined.
            case "logical": {
                if (expression.operator === "&&" && wholeRangesMask(expression)) return;
                // A conjunction with an inequality is the other side without the equality, as an and-not.
                const unequal = (side: Expression): side is Extract<Expression, { kind: "binary" }> => side.kind === "binary" && (side.operator === "!=" || side.operator === "!==");
                const [kept, negated] = unequal(expression.right) ? [expression.left, expression.right] : unequal(expression.left) ? [expression.right, expression.left] : [null, null];
                if (expression.operator === "&&" && kept !== null && negated !== null) {
                    maskVector(kept);
                    maskVector({ ...negated, operator: negated.operator === "!=" ? "==" : "===" });
                    code.push(...simd(vop.andNot));
                    return;
                }
                maskVector(expression.left);
                maskVector(expression.right);
                code.push(...simd(expression.operator === "&&" ? vop.and : vop.or));
                return;
            }
            case "conditional":
                maskVector(expression.consequent);
                maskVector(expression.alternate);
                maskVector(expression.test);
                code.push(...simd(vop.bitselect));
                return;
            default: break;
        }
        // A 32-bit integer is truthy where it isn't 0.
        if (typeOf(expression) === "number" && integerKind(expression) !== null && integerKind(expression) !== undefined) {
            integerVector(expression);
            code.push(...simd(vop.const), ...new Array<number>(16).fill(0), ...simd(vop.i32Ne));
            return;
        }
        work.spent += 4 * size(expression);
        byLane(() => emitCondition(expression));
        code.push(...simd(vop.i32Neg));
    };

    /** Under the enclosing `if`s' mask, keeps where it's clear the old vector, pushed after the new one. */
    const blendAfterOld = (): void => {
        if (mask !== null) code.push(op.localGet, ...unsigned(mask), ...simd(vop.bitselect));
    };

    /**
     * Stores a value to a column for each of the group's rows, one lane at a time, as `store` does; where the mask is
     * clear, the value there, without branching.
     */
    const storeEachLane = (column: number, value: Expression): void => {
        const { view } = columns[column];
        work.spent += 4 * (size(value) + (mask === null ? 1 : 3));
        for (let k = 0; k < 4; k++) {
            lane = k;
            if (mask === null) store(column, value);
            else {
                address(column);
                if (view === "f32" || view === "f64") emit(value);
                else emitInteger(value);
                if (view === "f32") code.push(op.f32DemoteF64);
                address(column);
                code.push(...loadOf(columns[column], columnOffset(column)));
                maskLane(k);
                code.push(op.select, ...storeOf(columns[column], columnOffset(column)));
            }
            lane = null;
        }
    };

    /**
     * Stores an integer column outside every span from the value's vector, lane by lane, where the mask is set; its
     * register, gathered for the mask if need be, holds the new vector for what reads it after.
     */
    const storeGathered = (column: number, value: Expression): void => {
        const { view } = columns[column];
        integerVector(value);
        if (mask !== null) {
            const old = vectorRegisters.get(column) ?? gather(column);
            code.push(op.localGet, ...unsigned(old));
            blendAfterOld();
        }
        const register = vectorRegisters.get(column) ?? scratch(v128Type);
        code.push(op.localSet, ...unsigned(register));
        vectorRegisters.set(column, register);
        work.spent += denseNarrow(column) ? 2 : 4;
        if (denseNarrow(column)) {
            // The four rows' 8 or 16-bit integers are next to each other: each lane's low bytes, gathered, in one store.
            const bytes = bytesOf(view);
            address(column);
            code.push(op.localGet, ...unsigned(register), op.localGet, ...unsigned(register), ...simd(vop.shuffle));
            for (let at = 0; at < 16; at++) code.push(at < 4 * bytes ? 4 * Math.floor(at / bytes) + at % bytes : 0);
            code.push(...simd(bytes === 1 ? vop.store32Lane : vop.store64Lane), 0, ...unsigned(columnOffset(column)), 0);
            return;
        }
        for (let k = 0; k < 4; k++) {
            lane = k;
            address(column);
            code.push(op.localGet, ...unsigned(register));
            if (view !== "i32" && view !== "u32") code.push(...simd(vop.i32ExtractLane), k, ...integerStore(view), ...unsigned(columnOffset(column)));
            else code.push(...simd(vop.store32Lane), 2, ...unsigned(columnOffset(column)), k);
            lane = null;
        }
    };

    /**
     * Writes a typed array resource's element for each of the group's rows, lane by lane, where the mask is set and the
     * element is one of its indexes, as `storeResourceElement` does for one; integer elements and values only.
     */
    const storeElements = (resource: number, element: Expression, value: Expression): void => {
        const name = arrayOf(resource);
        if (!(signedInteger(element) || unsignedInteger(element)) || name === "Uint8ClampedArray" || name === "Float32Array" || name === "Float64Array") throw notVectorizable;
        const { store: storeOperation, align } = elementAccess[name];
        const positions = scratch(v128Type);
        const lengths = scratch(v128Type);
        const values = scratch(v128Type);
        // Each lane's index, or where it isn't one, or the mask is clear, the element past the end.
        const within = alwaysWithin(resource, element);
        if (!within || mask !== null) {
            invariantVector(`length ${resource}`, () => {
                arrayParameter(resource, "length");
                code.push(...simd(vop.i32Splat));
            });
            code.push(op.localSet, ...unsigned(lengths));
        }
        integerVector(element);
        if (!within) {
            code.push(op.localTee, ...unsigned(positions), op.localGet, ...unsigned(lengths), op.localGet, ...unsigned(positions), op.localGet, ...unsigned(lengths), ...simd(vop.i32LtU));
            if (mask !== null) code.push(op.localGet, ...unsigned(mask), ...simd(vop.and));
            code.push(...simd(vop.bitselect));
        }
        else if (mask !== null) code.push(op.localGet, ...unsigned(lengths), op.localGet, ...unsigned(mask), ...simd(vop.bitselect));
        // Each lane's address, from the array's.
        if (align > 0) code.push(op.i32Const, align, ...simd(vop.i32Shl));
        invariantVector(`byteOffset ${resource}`, () => {
            arrayParameter(resource, "byteOffset");
            code.push(...simd(vop.i32Splat));
        });
        code.push(...simd(vop.i32Add), op.localSet, ...unsigned(positions));
        integerVector(value);
        code.push(op.localSet, ...unsigned(values));
        work.spent += 4 * 2 + (within ? 2 : 5);
        for (let k = 0; k < 4; k++) {
            code.push(op.localGet, ...unsigned(positions), ...simd(vop.i32ExtractLane), k);
            code.push(op.localGet, ...unsigned(values), ...simd(vop.i32ExtractLane), k, storeOperation, align, 0);
        }
    };

    /** Stamps the group's four rows' ticks where the mask is set, in one store, and their blocks and chunks. */

    const stampGroup = (current: Extract<Statement, { kind: "stamp" }>): void => {
        if (columns[current.column].muted !== true) {
            const tickAddress = (): void => { code.push(op.localGet, ...unsigned(columnParameter(current.column)), op.localGet, ...unsigned(rowLocal), op.i32Const, 2, op.i32Shl, op.i32Add); };
            tickAddress();
            code.push(op.localGet, ...unsigned(tickLocal), ...simd(vop.i32Splat));
            if (mask !== null) {
                tickAddress();
                code.push(...simd(vop.load), 2, 0, op.localGet, ...unsigned(mask), ...simd(vop.bitselect));
            }
            code.push(...simd(vop.store), 2, 0);
        }
        // The group may straddle two blocks or chunks. Under a mask each row whose lane is set stamps its own: a block or
        // chunk is other workers' rows' too, so it's only ever written the tick, never written back what was read.
        if (mask === null) {
            stampDense(current.blocks, blockShift, 0);
            stampDense(current.blocks, blockShift, 3);
            stampDense(current.chunks, chunkShift, 0);
            stampDense(current.chunks, chunkShift, 3);
            return;
        }
        for (const [dense, shift] of [[current.blocks, blockShift], [current.chunks, chunkShift]] as const) {
            if (columns[dense].muted === true || everyRow.has(dense)) continue;
            for (let k = 0; k < 4; k++) {
                maskLane(k);
                code.push(op.if, 0x40);
                code.push(op.localGet, ...unsigned(columnParameter(dense)), op.localGet, ...unsigned(rowLocal), op.i32Const, k, op.i32Add, op.i32Const, ...signed(shift), op.i32ShrU, op.i32Const, 2, op.i32Shl, op.i32Add);
                code.push(op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0, op.end);
            }
        }
    };

    const interleavedStatement = (current: Statement): void => {
        switch (current.kind) {
            case "set": {
                const vector = vectorLocals[current.local] ?? -1;
                if (vector >= 0) {
                    if (booleanLocals[current.local]) maskVector(current.value);
                    else if (floatLocals[current.local] === true) floatVector(current.value);
                    else integerVector(current.value);
                    if (mask !== null) code.push(op.localGet, ...unsigned(vector));
                    blendAfterOld();
                    code.push(op.localSet, ...unsigned(vector));
                    return;
                }
                work.spent += 4 * (size(current.value) + 1);
                for (let k = 0; k < 4; k++) {
                    lane = k;
                    emitAssigned(current.local, current.value);
                    if (mask !== null) {
                        code.push(op.localGet, ...unsigned(local(current.local)));
                        maskLane(k);
                        code.push(op.select);
                    }
                    code.push(op.localSet, ...unsigned(local(current.local)));
                    lane = null;
                }
                return;
            }
            case "store": {
                const vector = spanned.has(current.column) ? vectorRegisters.get(current.column) : undefined;
                if (vector === undefined && gatherable(current.column) && vectorizes(current.value)) return storeGathered(current.column, current.value);
                if (vector === undefined) return storeEachLane(current.column, current.value);
                if (columns[current.column].view !== "f32") integerVector(current.value);
                // An f32 field stores its value rounded to f32, which f32 lanes hold.
                else if (floatExact(current.value)) floatVector(current.value);
                // A 32-bit integer rounds to f32 as its f64 does, to nearest.
                else if (integerKind(current.value) === "i32" || integerKind(current.value) === "u32") {
                    integerVector(current.value);
                    code.push(...simd(integerKind(current.value) === "i32" ? vop.f32ConvertI32S : vop.f32ConvertI32U));
                }
                else {
                    work.spent += 4 * size(current.value);
                    floatLanes(() => emit(current.value));
                }
                if (mask !== null) code.push(op.localGet, ...unsigned(vector));
                blendAfterOld();
                code.push(op.localSet, ...unsigned(vector));
                return;
            }
            case "stamp": return stampGroup(current);
            case "if": {
                const test = scratch(v128Type);
                maskVector(current.test);
                code.push(op.localSet, ...unsigned(test));
                const outer = mask;
                const branch = (statements: readonly Statement[], negate: boolean): void => {
                    if (statements.length === 0) return;
                    const inner = scratch(v128Type);
                    if (outer === null) {
                        code.push(op.localGet, ...unsigned(test));
                        if (negate) code.push(...simd(vop.not));
                    }
                    else code.push(op.localGet, ...unsigned(outer), op.localGet, ...unsigned(test), ...simd(negate ? vop.andNot : vop.and));
                    code.push(op.localSet, ...unsigned(inner));
                    mask = inner;
                    // A few operations run for every group, as branching to skip them mispredicts on mixed rows; an arm
                    // of more is skipped where no row of the group takes it, as rows taking one way together do. So is
                    // one stamping ticks something watches, whose stamps under a mask are a row's lanes one at a time.
                    const skippable = statementsSize(statements) > armsBudget || stampsWatched(statements);
                    const registered = new Set(vectorRegisters.keys());
                    if (skippable) code.push(op.localGet, ...unsigned(inner), ...simd(vop.anyTrue), op.if, 0x40);
                    const own = skippable ? armSpans?.get(statements) : undefined;
                    for (const load of own?.load ?? []) load();
                    for (const statement of statements) interleavedStatement(statement);
                    for (const store of own?.store ?? []) store();
                    if (skippable) {
                        code.push(op.end);
                        // A register first set in the arm holds nothing where the arm was skipped.
                        for (const column of [...vectorRegisters.keys()]) if (!registered.has(column)) vectorRegisters.delete(column);
                    }
                    mask = outer;
                };
                withFacts(current.test, () => branch(current.consequent, false));
                branch(current.alternate, true);
                return;
            }
            case "resourceStore": return storeElements(current.index, current.element, current.value);
            default: throw notVectorizable;
        }
    };

    /** Whether the interleaved loop runs an expression: one of row columns, locals and parameters, and operators and `Math` on them. */
    const interleavable = (expression: Expression): boolean => {
        switch (expression.kind) {
            case "number": case "boolean": case "column": case "resource": case "args": case "shared": case "local": return true;
            case "unary": return interleavable(expression.operand);
            case "binary": case "logical": return interleavable(expression.left) && interleavable(expression.right);
            case "conditional": return interleavable(expression.test) && interleavable(expression.consequent) && interleavable(expression.alternate);
            case "math": return expression.arguments.every(interleavable);
            default: return false;
        }
    };
    const interleavableStatements = (statements: readonly Statement[]): boolean => statements.every(statement => {
        switch (statement.kind) {
            case "set": case "store": return interleavable(statement.value);
            case "resourceStore": return interleavable(statement.element) && interleavable(statement.value);
            case "stamp": return true;
            case "if": return interleavable(statement.test) && interleavableStatements(statement.consequent) && interleavableStatements(statement.alternate);
            default: return false;
        }
    });

    /** The operations an `if` arm of the interleaved loop runs for every group, past which it's skipped where no row takes it. */
    const armsBudget = 40;
    /** Whether statements stamp a tick column, or its blocks or chunks, that isn't muted. */
    const stampsWatched = (statements: readonly Statement[]): boolean => statements.some(statement =>
        statement.kind === "stamp" ? [statement.column, statement.blocks, statement.chunks].some(column => columns[column].muted !== true)
            : statement.kind === "if" ? stampsWatched(statement.consequent) || stampsWatched(statement.alternate)
                : statement.kind === "block" || statement.kind === "loop" ? stampsWatched(statement.body) : false);

    /**
     * Rows from `start` in groups of four, up to the last whole group, interleaved; leaves the row local at the first row
     * not done. Integer and boolean locals are vectors of the four rows' values; the rest have a local per lane.
     */
    const interleavedLoop = (): void => {
        try {
            interleavedGroups();
        }
        finally {
            // A program the loop gives up on, by throwing `notVectorizable`, leaves the next mode nothing of its state.
            rowAddresses.clear();
            vectorRegisters.clear();
            spanned.clear();
            invariants = null;
            vectorLocals = [];
            floatLocals = [];
            laneLocals = [];
            lane = null;
        }
    };
    const interleavedGroups = (): void => {
        if (!interleavableStatements(program.body)) throw notVectorizable;
        const used = columnsUsed(program.body, new Set());
        const stored = storedColumns(program.body, new Set());
        const spans = planSpans(used, stored);
        groupRows = 4;
        const floats = Array.from({ length: program.locals }, (_, k) => localTypes[k] === "number" && integerLocal(k) === null && !wideLocals[k] && !booleanLocals[k] && assignedValues.has(k));
        floatLocals = floats;
        for (let changed = true; changed;) {
            changed = false;
            for (const [index, values] of assignedValues) {
                if (floats[index] && !values.every(floatExact)) {
                    floats[index] = false;
                    changed = true;
                }
            }
        }
        const eligible = Array.from({ length: program.locals }, (_, k) => booleanLocals[k] || floats[k] || (integerLocal(k) !== null && !wideLocals[k]));
        // A local is a vector where some use of it is: an operand of an operation with a vector form, in a test, which
        // masks lanes, or stored from a vector. A local only a lane at a time reads has a local per lane.
        vectorLocals = eligible.map(vector => vector ? 0 : -1);
        const usedInVectors = new Array<boolean>(program.locals).fill(false);
        const uses = (expression: Expression, vectorContext: boolean): void => {
            const vector = vectorContext && (vectorizes(expression) || floatExact(expression) || typeOf(expression) === "boolean");
            switch (expression.kind) {
                case "local": if (vectorContext) usedInVectors[expression.local] = true; return;
                case "unary": return uses(expression.operand, vector);
                case "binary": case "logical": uses(expression.left, vector); return uses(expression.right, vector);
                case "conditional": uses(expression.test, vector); uses(expression.consequent, vector); return uses(expression.alternate, vector);
                case "math": for (const argument of expression.arguments) uses(argument, vector); return;
                default: return;
            }
        };
        // An assignment's value is used as its local is, to the fixed point.
        const visit = (statements: readonly Statement[]): void => {
            for (const statement of statements) {
                switch (statement.kind) {
                    case "set": if (usedInVectors[statement.local] === true) uses(statement.value, true); break;
                    case "store": uses(statement.value, spans.some(span => span.lanes.has(statement.column)) || (gatherable(statement.column) && vectorizes(statement.value))); break;
                    case "resourceStore": uses(statement.element, true); uses(statement.value, true); break;
                    case "if": uses(statement.test, true); visit(statement.consequent); visit(statement.alternate); break;
                    default: break;
                }
            }
        };
        for (let before = -1; before !== usedInVectors.filter(Boolean).length;) {
            before = usedInVectors.filter(Boolean).length;
            visit(program.body);
        }
        vectorLocals = eligible.map((vector, k) => vector && usedInVectors[k] ? scratch(v128Type) : -1);

        laneLocals = [1, 2, 3].map(() => Array.from({ length: program.locals }, (_, k) =>
            vectorLocals[k] >= 0 ? -1 : scratch(wideLocals[k] ? i64Type : integerLocal(k) === null && !booleanLocals[k] ? f64Type : i32Type)));
        // A component's columns of one stride view its bytes from one address, the group's first row's element.
        const owners = new Map<string, { readonly column: number; readonly own: number }>();
        const addresses = new Map<number, number>();
        for (const column of used) {
            const { component, stride } = columns[column];
            const key = component < 0 ? `column ${column}` : `${component}:${stride}`;
            let owner = owners.get(key);
            if (owner === undefined) owners.set(key, owner = { column, own: scratch(i32Type) });
            addresses.set(column, owner.own);
        }
        const spanVectors = spans.map(() => ({ rows: [0, 1, 2, 3].map(() => scratch(v128Type)), leaves: [0, 1, 2, 3].map(() => scratch(v128Type)) }));
        let packedShuffles = 0;
        const vectorEnd = scratch(i32Type);
        code.push(op.localGet, 1, op.localGet, 0, op.i32Sub, op.i32Const, ...signed(-4), op.i32And, op.localGet, 0, op.i32Add, op.localSet, ...unsigned(vectorEnd));
        invariants = { at: code.length, code: [], vectors: new Map() };
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(op.localGet, ...unsigned(rowLocal), op.localGet, ...unsigned(vectorEnd), op.i32GeS, op.brIf, 1);
        for (const { column, own } of owners.values()) {
            address(column);
            code.push(op.localSet, ...unsigned(own));
        }
        for (const [column, own] of addresses) rowAddresses.set(column, own);
        const loadSpan = (span: Span, s: number): void => {
            const { rows, leaves } = spanVectors[s];
            const own = addresses.get(span.owner) ?? 0;
            if (span.packed) {
                for (let k = 0; k < span.stride / 4; k++) code.push(op.localGet, ...unsigned(own), ...simd(vop.load), 2, ...unsigned(16 * k), op.localSet, ...unsigned(rows[k]));
                for (const [column, word] of span.lanes) {
                    packedShuffles += selectWords([0, 1, 2, 3].map(row => packedWord(span, rows, row, word)));
                    code.push(op.localSet, ...unsigned(leaves[word]));
                    vectorRegisters.set(column, leaves[word]);
                    spanned.add(column);
                }
                return;
            }
            rows.forEach((row, k) => code.push(op.localGet, ...unsigned(own), ...simd(vop.load), 2, ...unsigned(span.base + k * span.stride), op.localSet, ...unsigned(row)));
            transpose(rows, leaves);
            for (const [column, leaf] of span.lanes) {
                vectorRegisters.set(column, leaves[leaf]);
                spanned.add(column);
            }
        };
        // A span only a skippable arm uses is loaded, and stored back, in the arm, which groups no row of takes skip.
        const homes = spans.map(span => spanHome([...span.lanes.keys()]));
        spans.forEach((span, s) => { if (homes[s] === null) loadSpan(span, s); });
        const inArms = new Map<readonly Statement[], { readonly load: (() => void)[]; readonly store: (() => void)[] }>();
        spans.forEach((span, s) => {
            const home = homes[s];
            if (home === null || home === undefined) return;
            const entry = inArms.get(home) ?? { load: [], store: [] };
            entry.load.push(() => loadSpan(span, s));
            entry.store.push(() => storeSpan(span, s));
            inArms.set(home, entry);
        });
        armSpans = inArms;
        mask = null;
        // Each span's four loads and eight shuffles, and back, or a store a lane for each leaf stored; a packed span's
        // loads, a vector each, and the shuffles picking its leaves, and back.
        work.spent = packedShuffles + spans.reduce((total, span) => total + (span.packed ? span.stride / 4 : 12), 0);
        for (const current of program.body) interleavedStatement(current);
        for (const span of spans) {
            const written = [...span.lanes.keys()].filter(column => stored.has(column)).length;
            if (written > 0) work.spent += !span.whole ? 4 * written : span.packed ? 3 * (span.stride / 4) : 12;
        }
        // Four rows one at a time, as the scalar loop runs them, must cost clearly more.
        if (work.spent > 0.7 * 4 * statementsSize(program.body)) throw notVectorizable;
        spans.forEach((span, s) => { if (homes[s] === null) storeSpan(span, s); });
        armSpans = null;
        code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, 4, op.i32Add, op.localSet, ...unsigned(rowLocal), op.br, 0);
        code.push(op.end, op.end);
        code.splice(invariants.at, 0, ...invariants.code);
        invariants = null;
        /** Stores a span's stored leaves back from their vectors: up front's after the body, an arm's as it closes. */
        function storeSpan(span: Span, s: number): void {
            const { rows, leaves } = spanVectors[s];
            const own = addresses.get(span.owner) ?? 0;
            const written = [...span.lanes].filter(([column]) => stored.has(column));
            if (written.length === 0) return;
            if (span.packed && span.whole) {
                // Each vector of the rows' elements, its words of leaves stored from their vectors, the rest as loaded.
                const words = span.stride / 4;
                const stores = new Set(written.map(([, word]) => word));
                const vectors = rows.slice(0, words).map((_, k) => {
                    const vector = scratch(v128Type);
                    selectWords([0, 1, 2, 3].map(lane => {
                        const at = 4 * k + lane;
                        const word = at % words;
                        return stores.has(word) ? [leaves[word] ?? 0, Math.floor(at / words)] : [rows[k] ?? 0, lane];
                    }));
                    code.push(op.localSet, ...unsigned(vector));
                    return vector;
                });
                vectors.forEach((vector, k) => code.push(op.localGet, ...unsigned(own), op.localGet, ...unsigned(vector), ...simd(vop.store), 2, ...unsigned(16 * k)));
                return;
            }
            if (span.whole) {
                transpose(leaves, rows);
                // A row reaching past its element stores whole but the last, which stores its element's bytes alone.
                const last = span.base + 16 > span.stride ? span.stride - span.base : 16;
                rows.forEach((row, k) => {
                    const at = span.base + k * span.stride;
                    if (k < 3 || last === 16) return void code.push(op.localGet, ...unsigned(own), op.localGet, ...unsigned(row), ...simd(vop.store), 2, ...unsigned(at));
                    if (last >= 8) code.push(op.localGet, ...unsigned(own), op.localGet, ...unsigned(row), ...simd(vop.store64Lane), 2, ...unsigned(at), 0);
                    if (last % 8 === 4) code.push(op.localGet, ...unsigned(own), op.localGet, ...unsigned(row), ...simd(vop.store32Lane), 2, ...unsigned(at + last - 4), (last - 4) / 4);
                });
                return;
            }
            for (const [column, leaf] of written) {
                for (let k = 0; k < 4; k++) code.push(op.localGet, ...unsigned(own), op.localGet, ...unsigned(leaves[leaf]), ...simd(vop.store32Lane), 2, ...unsigned(columns[column].offset + k * span.stride), k);
            }
        }
    };
    /** By skippable arm, what loads its spans at its start and stores them back at its end; null outside the interleaved loop. */
    let armSpans: ReadonlyMap<readonly Statement[], { readonly load: readonly (() => void)[]; readonly store: readonly (() => void)[] }> | null = null;
    /**
     * The innermost skippable arm holding every use of `leaves` outside an `if` test, which a span of them is loaded in;
     * null for one used outside every skippable arm.
     */
    const spanHome = (leaves: readonly number[]): readonly Statement[] | null => {
        let common: (readonly Statement[])[] | undefined;
        const use = (chain: readonly (readonly Statement[])[]): void => {
            if (common === undefined) common = [...chain];
            else {
                let k = 0;
                while (k < common.length && k < chain.length && common[k] === chain[k]) k++;
                common.length = k;
            }
        };
        const reads = (statements: readonly Statement[]): boolean => [...columnsUsed(statements, new Set())].some(column => leaves.includes(column));
        const visit = (statements: readonly Statement[], chain: readonly (readonly Statement[])[]): void => {
            for (const statement of statements) {
                if (statement.kind !== "if") {
                    if (reads([statement])) use(chain);
                    continue;
                }
                if (reads([{ kind: "if", test: statement.test, consequent: [], alternate: [] }])) use(chain);
                for (const arm of [statement.consequent, statement.alternate]) visit(arm, statementsSize(arm) > armsBudget ? [...chain, arm] : chain);
            }
        };
        visit(program.body, []);
        return common === undefined || common.length === 0 ? null : common[common.length - 1] ?? null;
    };

    // ---- Within a row (SLP): statements over a component's leaves that match lane for lane become one f32x4 operation. ----

    type Window = { readonly component: number; readonly base: number; readonly lanes: number };
    type VectorExpression =
        | { readonly kind: "pack"; readonly pack: Pack }
        | { readonly kind: "load"; readonly column: number; readonly window: Window }
        | { readonly kind: "constant"; readonly values: readonly number[] }
        | { readonly kind: "splat"; readonly expression: Expression }
        | { readonly kind: "binary"; readonly operator: keyof typeof arithmeticVector; readonly left: VectorExpression; readonly right: VectorExpression }
        | { readonly kind: "negate"; readonly operand: VectorExpression }
        | { readonly kind: "math"; readonly name: string; readonly arguments: readonly VectorExpression[] };
    /** Snapshot locals that hold a component's leaves, loaded as one vector at the first of their `set`s. */
    type Pack = { readonly first: number; readonly column: number; readonly window: Window; readonly lanes: Map<number, number>; used: boolean; local: number };
    /** Consecutive stores fused into one vector expression; `stored` has each lane of `window` a store writes, the rest kept. */
    type Group = { readonly length: number; readonly column: number; readonly window: Window; readonly value: VectorExpression; readonly stored: readonly boolean[] };

    /** f32 leaves of one component, as consecutive lanes from the lowest offset; null if they can't be. */
    const windowOf = (laneColumns: readonly number[]): Window | null => {
        const infos = laneColumns.map(column => columns[column]);
        const first = infos[0];
        if (first === undefined || infos.some(info => info.view !== storageView || info.boolean || info.component !== first.component || info.component < 0)) return null;
        const base = Math.min(...infos.map(info => info.offset));
        const lanes = infos.map(info => (info.offset - base) / leafBytes);
        if (lanes.some(lane => lane > 3) || new Set(lanes).size !== lanes.length) return null;
        return { component: first.component, base, lanes: Math.max(...lanes) + 1 };
    };
    const laneIn = (window: Window, column: number): number => (columns[column].offset - window.base) / leafBytes;

    const elementAddress = (column: number): void => {
        code.push(op.localGet, ...unsigned(columnParameter(column)), op.localGet, ...unsigned(rowLocal), op.i32Const, ...signed(columns[column].stride), op.i32Mul, op.i32Add);
    };
    /**
     * Loads a window's lanes. Three or four lanes load 16 bytes, which can read up to 12 past the element:
     * columns keep `columnSlack` bytes after their last row for that. Two or one load only their lanes.
     */
    const loadWindow = (column: number, { base, lanes }: Window): void => {
        elementAddress(column);
        if (lanes >= 3) return void code.push(...simd(vop.load), 2, ...unsigned(base));
        code.push(...simd(lanes === 1 ? vop.load32Zero : vop.load64Zero), 2, ...unsigned(base));
    };
    /** Stores a window's lanes from a v128 local, without touching the rest of the element. */
    const storeWindow = (column: number, { base, lanes }: Window, value: number): void => {
        elementAddress(column);
        code.push(op.localGet, ...unsigned(value));
        if (lanes === 4) return void code.push(...simd(vop.store), 2, ...unsigned(base));
        code.push(...simd(vop.store64Lane), 2, ...unsigned(base), 0);
        if (lanes !== 3) return;
        elementAddress(column);
        code.push(op.localGet, ...unsigned(value), ...simd(vop.store32Lane), 2, ...unsigned(base + 8), 2);
    };

    /** Plans the fusion of top-level statements. Statement index to group, and which `set`s only feed groups. */
    /**
     * With `whole`, for the across-elements loop, a group's window is its stores' component's whole element, and lanes
     * no store writes are kept.
     */
    const planLanes = (whole = false): { readonly groups: ReadonlyMap<number, Group>; readonly packs: ReadonlyMap<number, Pack>; readonly skipped: ReadonlySet<number> } => {
        const body = program.body;
        const assignments = new Map<number, number>();
        const uses = new Map<number, number>();
        const countExpression = (expression: Expression): void => {
            switch (expression.kind) {
                case "local": uses.set(expression.local, (uses.get(expression.local) ?? 0) + 1); return;
                case "unary": return countExpression(expression.operand);
                case "binary": case "logical": countExpression(expression.left); return countExpression(expression.right);
                case "conditional": countExpression(expression.test); countExpression(expression.consequent); return countExpression(expression.alternate);
                case "math": for (const parameter of expression.arguments) countExpression(parameter); return;
                default: return;
            }
        };
        const countStatements = (statements: readonly Statement[]): void => {
            for (const statement of statements) {
                switch (statement.kind) {
                    case "set": assignments.set(statement.local, (assignments.get(statement.local) ?? 0) + 1); countExpression(statement.value); break;
                    case "store": countExpression(statement.value); break;
                    case "branchIf": countExpression(statement.test); break;
                    case "find": countExpression(statement.entity); break;
                    case "lookupStore": countExpression(statement.value); break;
                    case "if": countExpression(statement.test); countStatements(statement.consequent); countStatements(statement.alternate); break;
                    case "block": case "loop": countStatements(statement.body); break;
                    default: break;
                }
            }
        };
        countStatements(body);

        // Packs: single-assignment snapshot locals of one component's leaves, with no store to it between their sets.
        const packOfLocal = new Map<number, Pack>();
        const open = new Map<number, { first: number; columns: number[]; locals: number[] }>();
        const packs = new Map<number, Pack>();
        const close = (component: number): void => {
            const pending = open.get(component);
            open.delete(component);
            if (pending === undefined || pending.columns.length < 2) return;
            const window = windowOf(pending.columns);
            if (window === null) return;
            const pack: Pack = { first: pending.first, column: pending.columns[0], window, lanes: new Map(), used: false, local: -1 };
            pending.locals.forEach((local, i) => {
                pack.lanes.set(local, laneIn(window, pending.columns[i]));
                packOfLocal.set(local, pack);
            });
            packs.set(pending.first, pack);
        };
        body.forEach((statement, index) => {
            if (statement.kind === "set" && statement.value.kind === "column" && assignments.get(statement.local) === 1) {
                const info = columns[statement.value.column];
                if (info.view === storageView && !info.boolean && info.component >= 0) {
                    const pending = open.get(info.component) ?? { first: index, columns: [], locals: [] };
                    open.set(info.component, pending);
                    pending.columns.push(statement.value.column);
                    pending.locals.push(statement.local);
                    return;
                }
            }
            if (statement.kind === "store") close(columns[statement.column].component);
            if (statement.kind !== "set") for (const component of [...open.keys()]) close(component);
        });
        for (const component of [...open.keys()]) close(component);

        /** Whether an expression reads a leaf (by component and offset) in `written`. */
        const reads = (expression: Expression, written: ReadonlySet<string>): boolean => {
            switch (expression.kind) {
                case "column": return written.has(`${columns[expression.column].component}:${columns[expression.column].offset}`);
                case "unary": return reads(expression.operand, written);
                case "binary": case "logical": return reads(expression.left, written) || reads(expression.right, written);
                case "conditional": return reads(expression.test, written) || reads(expression.consequent, written) || reads(expression.alternate, written);
                case "math": return expression.arguments.some(parameter => reads(parameter, written));
                default: return false;
            }
        };
        /** Fused stores read everything before writing, so no store may read a leaf an earlier one in the group wrote. */
        const readsEarlierStore = (stores: readonly Extract<Statement, { kind: "store" }>[]): boolean => {
            const written = new Set<string>();
            for (const store of stores) {
                if (reads(store.value, written)) return true;
                written.add(`${columns[store.column].component}:${columns[store.column].offset}`);
            }
            return false;
        };
        const groupUses = new Map<number, number>();
        /** Matches one expression per lane; null if they don't line up. */
        /** Matches one expression per lane, a lane no store writes undefined; null if they don't line up. */
        const match = (lanes: readonly (Expression | undefined)[]): VectorExpression | null => {
            const defined = lanes.flatMap((lane, i) => lane === undefined ? [] : [{ lane, i }]);
            const first = defined[0]?.lane;
            if (first === undefined) return null;
            /** Each lane's part by `part`, undefined where the lane is or where `part` gives undefined; null if any defined lane has none. */
            const parts = (part: (lane: Expression) => Expression | undefined): (Expression | undefined)[] | null => {
                const result = lanes.map(lane => lane === undefined ? undefined : part(lane));
                return defined.every(({ i }) => result[i] !== undefined) ? result : null;
            };
            if (defined.every(({ lane }) => JSON.stringify(lane) === JSON.stringify(first))) return { kind: "splat", expression: first };
            if (defined.every(({ lane }) => lane.kind === "number")) return { kind: "constant", values: lanes.map(lane => lane?.kind === "number" ? lane.value : 0) };
            if (first.kind === "local") {
                const pack = packOfLocal.get(first.local);
                if (pack !== undefined && defined.every(({ lane, i }) => lane.kind === "local" && packOfLocal.get(lane.local) === pack && pack.lanes.get(lane.local) === i)) {
                    for (const { lane } of defined) if (lane.kind === "local") groupUses.set(lane.local, (groupUses.get(lane.local) ?? 0) + 1);
                    return { kind: "pack", pack };
                }
                return null;
            }
            if (first.kind === "column") {
                const laneColumns = defined.flatMap(({ lane }) => lane.kind === "column" ? [lane.column] : []);
                const window = laneColumns.length === defined.length ? windowOf(laneColumns) : null;
                if (window === null) return null;
                // The window starts where its lane 0 is, whether or not a store reads it.
                const base = columns[laneColumns[0]].offset - (defined[0]?.i ?? 0) * leafBytes;
                const placed: Window = { component: window.component, base, lanes: Math.max(window.lanes, lanes.length) };
                return base >= 0 && laneColumns.every((column, k) => laneIn(placed, column) === defined[k]?.i) ? { kind: "load", column: laneColumns[0], window: placed } : null;
            }
            if (first.kind === "binary" && isArithmetic(first.operator)) {
                const { operator } = first;
                const lefts = parts(lane => lane.kind === "binary" && lane.operator === operator ? lane.left : undefined);
                const rights = parts(lane => lane.kind === "binary" && lane.operator === operator ? lane.right : undefined);
                if (lefts === null || rights === null) return null;
                const left = match(lefts);
                const right = left === null ? null : match(rights);
                return left === null || right === null ? null : { kind: "binary", operator, left, right };
            }
            if (first.kind === "unary" && (first.operator === "-" || first.operator === "+")) {
                const operator = first.operator;
                const operands = parts(lane => lane.kind === "unary" && lane.operator === operator ? lane.operand : undefined);
                if (operands === null) return null;
                const operand = match(operands);
                return operand === null ? null : operator === "-" ? { kind: "negate", operand } : operand;
            }
            if (first.kind === "math" && vectorMath(first.name, first.arguments.length)) {
                const parameters: VectorExpression[] = [];
                for (let i = 0; i < first.arguments.length; i++) {
                    const lanesOfParameter = parts(lane => lane.kind === "math" && lane.name === first.name && lane.arguments.length === first.arguments.length ? lane.arguments[i] : undefined);
                    const parameter = lanesOfParameter === null ? null : match(lanesOfParameter);
                    if (parameter === null) return null;
                    parameters.push(parameter);
                }
                return { kind: "math", name: first.name, arguments: parameters };
            }
            return null;
        };

        // Groups: consecutive stores to two or more leaves of one component whose values match lane for lane, each leaf
        // once; a store to a leaf stored again starts the next.
        const groups = new Map<number, Group>();
        for (let index = 0; index < body.length;) {
            const statement = body[index];
            if (statement.kind !== "store") {
                index++;
                continue;
            }
            const component = columns[statement.column].component;
            const leaves = new Set<number>();
            let end = index;
            while (end < body.length) {
                const next = body[end];
                if (next.kind !== "store" || columns[next.column].component !== component || leaves.has(columns[next.column].offset)) break;
                leaves.add(columns[next.column].offset);
                end++;
            }
            const stores = body.slice(index, end).flatMap(store => store.kind === "store" ? [store] : []);
            const found = stores.length >= (whole ? 1 : 2) ? windowOf(stores.map(store => store.column)) : null;
            const stride = columns[statement.column].stride;
            const window: Window | null = found === null ? null
                : !whole ? (found.lanes === stores.length ? found : null)
                : stride % leafBytes === 0 && found.base + found.lanes * leafBytes <= stride ? { component: found.component, base: 0, lanes: stride / leafBytes } : null;
            const lanes: (Expression | undefined)[] = Array.from({ length: window?.lanes ?? 0 }, () => undefined);
            if (window !== null) for (const store of stores) lanes[laneIn(window, store.column)] = store.value;
            const before = new Map(groupUses);
            const value = window !== null && !readsEarlierStore(stores) ? match(lanes) : null;
            if (window !== null && value !== null) {
                groups.set(index, { length: stores.length, column: stores[0].column, window, value, stored: lanes.map(lane => lane !== undefined) });
                const markUsed = (expression: VectorExpression): void => {
                    if (expression.kind === "pack") expression.pack.used = true;
                    else if (expression.kind === "binary") { markUsed(expression.left); markUsed(expression.right); }
                    else if (expression.kind === "negate") markUsed(expression.operand);
                    else if (expression.kind === "math") expression.arguments.forEach(markUsed);
                };
                markUsed(value);
            }
            else {
                groupUses.clear();
                for (const [local, count] of before) groupUses.set(local, count);
            }
            index = end;
        }

        // A snapshot `set` whose local is only read through vectors needn't run as a scalar.
        const skipped = new Set<number>();
        body.forEach((statement, index) => {
            if (statement.kind === "set" && packOfLocal.get(statement.local)?.used === true && (uses.get(statement.local) ?? 0) === (groupUses.get(statement.local) ?? 0)) skipped.add(index);
        });
        return { groups, packs, skipped };
    };

    const emitVectorExpression = (expression: VectorExpression): void => {
        switch (expression.kind) {
            case "pack": code.push(op.localGet, ...unsigned(expression.pack.local)); return;
            case "load": return loadWindow(expression.column, expression.window);
            case "constant": code.push(...vectorConstant(expression.values)); return;
            case "splat": return emitSplat(expression.expression);
            case "binary":
                emitVectorExpression(expression.left);
                emitVectorExpression(expression.right);
                code.push(...simd(arithmeticVector[expression.operator]));
                return;
            case "negate":
                emitVectorExpression(expression.operand);
                code.push(...simd(negateVector));
                return;
            case "math":
                for (const parameter of expression.arguments) emitVectorExpression(parameter);
                emitVectorMath(expression.name, expression.arguments.length);
                return;
        }
    };

    /** The row body, with planned groups fused; returns whether anything was. */
    const emitLaneBody = (): boolean => {
        const { groups, packs, skipped } = planLanes();
        const body = program.body;
        for (let index = 0; index < body.length; index++) {
            const pack = packs.get(index);
            if (pack?.used === true) {
                pack.local = scratch(v128Type);
                loadWindow(pack.column, pack.window);
                code.push(op.localSet, ...unsigned(pack.local));
            }
            const group = groups.get(index);
            if (group !== undefined) {
                const value = scratch(v128Type);
                emitVectorExpression(group.value);
                code.push(op.localSet, ...unsigned(value));
                storeWindow(group.column, group.window, value);
                index += group.length - 1;
                continue;
            }
            if (!skipped.has(index)) statement(body[index]);
        }
        return groups.size > 0;
    };

    // ---- Across rows for interleaved elements: four rows of a `stride`-byte element are `4 * stride / laneBytes` whole vectors. ----

    type LanePlan = ReturnType<typeof planLanes>;
    /** Whether a value calls an import: `%` and `**`, which only integers by a literal skip, and most `Math` functions. */
    const callsImport = (expression: Expression): boolean => {
        switch (expression.kind) {
            case "unary": return callsImport(expression.operand);
            case "binary": return expression.operator === "%" || expression.operator === "**" || callsImport(expression.left) || callsImport(expression.right);
            case "logical": return callsImport(expression.left) || callsImport(expression.right);
            case "conditional": return callsImport(expression.test) || callsImport(expression.consequent) || callsImport(expression.alternate);
            case "math": return !native.has(expression.name) || expression.arguments.some(callsImport);
            default: return false;
        }
    };
    /** Computes each largest row-independent value calling an import within `statements` into a local of its own. */
    const hoist = (statements: readonly Statement[]): void => {
        const visit = (expression: Expression): void => {
            if (hoisted.has(expression)) return;
            if (rowIndependent(expression) && callsImport(expression)) {
                emit(expression);
                const value = scratch(f64Type);
                code.push(op.localSet, ...unsigned(value));
                hoisted.set(expression, value);
                return;
            }
            switch (expression.kind) {
                case "unary": return visit(expression.operand);
                case "binary": case "logical":
                    visit(expression.left);
                    visit(expression.right);
                    return;
                case "conditional":
                    visit(expression.test);
                    visit(expression.consequent);
                    visit(expression.alternate);
                    return;
                case "math": return expression.arguments.forEach(visit);
                case "resourceElement": return visit(expression.element);
                default: return;
            }
        };
        for (const current of statements) {
            switch (current.kind) {
                case "set": case "store": visit(current.value); break;
                case "resourceStore":
                    visit(current.element);
                    visit(current.value);
                    break;
                case "if":
                    visit(current.test);
                    hoist(current.consequent);
                    hoist(current.alternate);
                    break;
                case "block": case "loop": hoist(current.body); break;
                case "branchIf": visit(current.test); break;
                case "find": visit(current.entity); break;
                case "lookupStore": visit(current.value); break;
                case "probe": current.values.forEach(visit); break;
                case "listRow": visit(current.index); break;
                case "intrinsic":
                    for (const operand of current.operands) operand.forEach(visit);
                    hoist(current.body);
                    break;
                default: break;
            }
        }
    };
    /** Whether a value is the same for every row. */
    const rowIndependent = (expression: Expression): boolean => {
        switch (expression.kind) {
            case "number": case "boolean": case "resource": case "args": case "shared": return true;
            case "unary": return rowIndependent(expression.operand);
            case "binary": case "logical": return rowIndependent(expression.left) && rowIndependent(expression.right);
            case "conditional": return rowIndependent(expression.test) && rowIndependent(expression.consequent) && rowIndependent(expression.alternate);
            case "math": return expression.arguments.every(rowIndependent);
            default: return false;
        }
    };
    /**
     * Whether the planned groups are the whole body and run unchanged on flat vectors of four rows: each group stores
     * whole elements and reads windows from byte 0 of components with the same stride, so lane `l` of vector `j` is the
     * same leaf in every operand. Snapshot sets must be skipped, and stamps run as in the across-rows loop.
     */
    const acrossElements = ({ groups, skipped }: LanePlan): boolean => {
        if (groups.size === 0) return false;
        const whole = (column: number, window: Window, stride: number): boolean => window.base === 0 && columns[column].stride === stride;
        const assignments = new Map<number, number>();
        const countSets = (statements: readonly Statement[]): void => {
            for (const statement of statements) {
                if (statement.kind === "set") assignments.set(statement.local, (assignments.get(statement.local) ?? 0) + 1);
                else if (statement.kind === "if") { countSets(statement.consequent); countSets(statement.alternate); }
                else if (statement.kind === "block" || statement.kind === "loop") countSets(statement.body);
            }
        };
        countSets(program.body);
        const rowLocals = new Set<number>();
        const fits = (expression: VectorExpression, stride: number): boolean => {
            switch (expression.kind) {
                case "pack": return whole(expression.pack.column, expression.pack.window, stride);
                case "load": return whole(expression.column, expression.window, stride);
                case "constant": return true;
                case "splat": return rowIndependent(expression.expression) || spreadable(expression.expression, rowLocals);
                case "binary": return fits(expression.left, stride) && fits(expression.right, stride);
                case "negate": return fits(expression.operand, stride);
                case "math": return expression.arguments.every(parameter => fits(parameter, stride));
            }
        };
        const body = program.body;
        for (let index = 0; index < body.length; index++) {
            const group = groups.get(index);
            if (group !== undefined) {
                const { stride } = columns[group.column];
                if (group.window.base !== 0 || group.window.lanes * leafBytes !== stride || !fits(group.value, stride)) return false;
                index += group.length - 1;
                continue;
            }
            const statement = body[index];
            if (skipped.has(index) || statement.kind === "stamp") continue;
            // A local assigned once a value of the row, computed four rows at a time.
            if (statement.kind === "set" && assignments.get(statement.local) === 1 && spreadable(statement.value, rowLocals)) {
                rowLocals.add(statement.local);
                continue;
            }
            return false;
        }
        return true;
    };

    /**
     * Whether a value of one row computes four rows at a time, as vectors of rows: arithmetic on float leaves of row
     * columns, constants and locals in `rowLocals`.
     */
    const spreadable = (expression: Expression, rowLocals: ReadonlySet<number>): boolean => {
        switch (expression.kind) {
            case "number": case "resource": case "args": case "shared": return true;
            case "local": return rowLocals.has(expression.local);
            case "column": {
                const { view, boolean, component } = columns[expression.column];
                return view === storageView && !boolean && component >= 0;
            }
            case "unary": return (expression.operator === "-" || expression.operator === "+") && spreadable(expression.operand, rowLocals);
            case "binary": return isArithmetic(expression.operator) && spreadable(expression.left, rowLocals) && spreadable(expression.right, rowLocals);
            case "math": return vectorMath(expression.name, expression.arguments.length) && expression.arguments.every(argument => spreadable(argument, rowLocals));
            default: return false;
        }
    };
    /** Vectors of the four rows' values of per-row locals the across-elements loop computed, by local: one, or two of f64 lanes. */
    const rowVectors = new Map<number, readonly number[]>();
    /** Rows `vectorLanes * part` on of the group's four, the value of each in a lane. */
    const emitRows = (expression: Expression, part: number): void => {
        switch (expression.kind) {
            case "number": case "resource": case "args": case "shared": return emitSplat(expression);
            case "local": {
                const vectors = rowVectors.get(expression.local);
                if (vectors === undefined) throw new Error("A per-row local is read before it's computed.");
                code.push(op.localGet, ...unsigned(vectors[part]));
                return;
            }
            case "column": {
                const { stride, offset } = columns[expression.column];
                const first = vectorLanes * part;
                if (stride === leafBytes) {
                    elementAddress(expression.column);
                    loadLanes(offset + first * leafBytes);
                    return;
                }
                for (let lane = 0; lane < vectorLanes; lane++) {
                    elementAddress(expression.column);
                    const at = unsigned(offset + (first + lane) * stride);
                    if (storage64) code.push(op.f64Load, 3, ...at);
                    else code.push(op.f32Load, 2, ...at);
                    if (wide && !storage64) code.push(op.f64PromoteF32);
                    if (lane === 0) code.push(...simd(wide ? vop.f64Splat : vop.f32Splat));
                    else code.push(...simd(wide ? vop.f64ReplaceLane : vop.f32ReplaceLane), lane);
                }
                return;
            }
            case "unary":
                emitRows(expression.operand, part);
                if (expression.operator === "-") code.push(...simd(negateVector));
                return;
            case "binary":
                if (!isArithmetic(expression.operator)) throw notVectorizable;
                emitRows(expression.left, part);
                emitRows(expression.right, part);
                code.push(...simd(arithmeticVector[expression.operator]));
                return;
            case "math":
                for (const argument of expression.arguments) emitRows(argument, part);
                emitVectorMath(expression.name, expression.arguments.length);
                return;
            default: throw notVectorizable;
        }
    };
    /** The group's four rows of a value, in a local per vector of rows. */
    const rowsOf = (expression: Expression): number[] => Array.from({ length: 4 / vectorLanes }, (_, part) => {
        emitRows(expression, part);
        const vector = scratch(v128Type);
        code.push(op.localSet, ...unsigned(vector));
        return vector;
    });
    /**
     * Vector `vector` of `stride`-byte elements whose every leaf is its row's value in `rows`: each lane the value of the
     * row its leaf is in, shuffled from the one or two vectors of rows holding them.
     */
    const spread = (rows: readonly number[], vector: number, stride: number): void => {
        const leaves = stride / leafBytes;
        const laneSize = 16 / vectorLanes;
        const sources = Array.from({ length: vectorLanes }, (_, lane) => Math.floor((vector * vectorLanes + lane) / leaves));
        const first = Math.floor(sources[0] / vectorLanes);
        const pattern = sources.flatMap(row => {
            const base = (Math.floor(row / vectorLanes) === first ? 0 : 16) + (row % vectorLanes) * laneSize;
            return Array.from({ length: laneSize }, (_, byte) => base + byte);
        });
        code.push(op.localGet, ...unsigned(rows[first]), op.localGet, ...unsigned(rows[Math.min(first + 1, rows.length - 1)]), ...simd(vop.shuffle), ...pattern);
    };
    /** By the value it spreads, in the group being emitted, its vectors of rows. */
    const spreads = new Map<string, readonly number[]>();
    /** Computes the rows of each row-dependent value a group's vector expression spreads, before its stores. */
    const prepareSpreads = (expression: VectorExpression): void => {
        switch (expression.kind) {
            case "splat":
                if (!rowIndependent(expression.expression) && !spreads.has(JSON.stringify(expression.expression))) spreads.set(JSON.stringify(expression.expression), rowsOf(expression.expression));
                return;
            case "binary": prepareSpreads(expression.left); return prepareSpreads(expression.right);
            case "negate": return prepareSpreads(expression.operand);
            case "math": return expression.arguments.forEach(prepareSpreads);
            default: return;
        }
    };

    /** Vector `vector` of an expression over four rows of `stride`-byte elements; packs are in `packVectors`. */
    const emitElementExpression = (expression: VectorExpression, vector: number, stride: number, packVectors: ReadonlyMap<Pack, readonly number[]>): void => {
        switch (expression.kind) {
            case "pack": {
                // Every pack a group uses is loaded at its first set, before the group.
                const local = packVectors.get(expression.pack)?.[vector];
                if (local === undefined) throw new Error("A pack is used before it's loaded.");
                code.push(op.localGet, ...unsigned(local));
                return;
            }
            case "load":
                elementAddress(expression.column);
                loadLanes(laneBytes * vector);
                return;
            case "constant": code.push(...vectorConstant([0, 1, 2, 3].map(lane => expression.values[((laneBytes * vector + leafBytes * lane) % stride) / leafBytes] ?? 0))); return;
            case "splat": {
                const rows = spreads.get(JSON.stringify(expression.expression));
                if (rows === undefined) return emitSplat(expression.expression);
                return spread(rows, vector, stride);
            }
            case "binary":
                emitElementExpression(expression.left, vector, stride, packVectors);
                emitElementExpression(expression.right, vector, stride, packVectors);
                code.push(...simd(arithmeticVector[expression.operator]));
                return;
            case "negate":
                emitElementExpression(expression.operand, vector, stride, packVectors);
                code.push(...simd(negateVector));
                return;
            case "math":
                for (const parameter of expression.arguments) emitElementExpression(parameter, vector, stride, packVectors);
                emitVectorMath(expression.name, expression.arguments.length);
                return;
        }
    };

    /**
     * Rows from `start` in groups of four, up to the last whole group, with every group as `stride / 4` full-vector loads,
     * operations and stores; leaves the row local at the first row not done. Vectors stay inside the four rows' elements,
     * and each vector's store only touches bytes no other vector reads.
     */
    const elementsLoop = ({ groups, packs, skipped: skippedSets }: LanePlan): void => {
        groupRows = 4;
        const vectorEnd = scratch(i32Type);
        code.push(op.localGet, 1, op.localGet, 0, op.i32Sub, op.i32Const, ...signed(-4), op.i32And, op.localGet, 0, op.i32Add, op.localSet, ...unsigned(vectorEnd));
        code.push(op.block, 0x40, op.loop, 0x40);
        code.push(op.localGet, ...unsigned(rowLocal), op.localGet, ...unsigned(vectorEnd), op.i32GeS, op.brIf, 1);
        mask = null;
        elementsGroup({ groups, packs, skipped: skippedSets }, null);
        code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, 4, op.i32Add, op.localSet, ...unsigned(rowLocal), op.br, 0);
        code.push(op.end, op.end);
    };
    /**
     * Four rows' elements from the row local. `rows` is the rows' mask, in vectors of rows as `rowsOf` gives values:
     * where set, the row's leaves are stored and its stamps set; elsewhere they keep what they hold.
     */
    const elementsGroup = ({ groups, packs, skipped: skippedSets }: LanePlan, rows: readonly number[] | null): void => {
        const vectors = (stride: number): number => 4 * stride / laneBytes;
        const packVectors = new Map<Pack, number[]>();
        const body = program.body;
        for (let index = 0; index < body.length; index++) {
            const pack = packs.get(index);
            if (pack?.used === true) {
                const locals = Array.from({ length: vectors(columns[pack.column].stride) }, (_, vector) => {
                    const local = scratch(v128Type);
                    elementAddress(pack.column);
                    loadLanes(laneBytes * vector);
                    code.push(op.localSet, ...unsigned(local));
                    return local;
                });
                packVectors.set(pack, locals);
            }
            const group = groups.get(index);
            if (group !== undefined) {
                const { stride } = columns[group.column];
                spreads.clear();
                prepareSpreads(group.value);
                for (let vector = 0; vector < vectors(stride); vector++) {
                    // By lane, whether a store writes its leaf.
                    const written = Array.from({ length: vectorLanes }, (_, lane) => group.stored[((laneBytes * vector + leafBytes * lane) % stride) / leafBytes] === true);
                    if (!written.includes(true)) continue;
                    const value = scratch(v128Type);
                    emitElementExpression(group.value, vector, stride, packVectors);
                    if (written.includes(false) || rows !== null) {
                        elementAddress(group.column);
                        loadLanes(laneBytes * vector);
                        if (written.includes(false)) code.push(...simd(vop.const), ...written.flatMap(lane => new Array<number>(16 / vectorLanes).fill(lane ? 0xff : 0)));
                        if (rows !== null) {
                            spread(rows, vector, stride);
                            if (written.includes(false)) code.push(...simd(vop.and));
                        }
                        code.push(...simd(vop.bitselect));
                    }
                    code.push(op.localSet, ...unsigned(value));
                    elementAddress(group.column);
                    code.push(op.localGet, ...unsigned(value));
                    storeLanes(laneBytes * vector);
                }
                index += group.length - 1;
                continue;
            }
            const statement = body[index];
            if (statement.kind === "stamp") {
                groupRows = 4;
                mask = rows?.[0] ?? null;
                maskHigh = rows?.[1] ?? null;
                rowsStatement(statement);
                mask = maskHigh = null;
            }
            else if (statement.kind === "set" && !skippedSets.has(index)) rowVectors.set(statement.local, rowsOf(statement.value));
        }
        rowVectors.clear();
    };

    try {
        const parameterCount = beforeLookups + lookupParameters + indexParameters + upParameters;
        collectFinds(program.body);
        /** Leaves 1 if any filter's tick at `(row >> shift) * 4` in its `parameter` array is newer than `lastRun`. */
        const anyNewer = (parameter: (filter: number) => number, shift: number): void => {
            for (let filter = 0; filter < filters; filter++) {
                code.push(op.localGet, ...unsigned(parameter(filter)), op.localGet, ...unsigned(rowLocal));
                if (shift > 0) code.push(op.i32Const, ...signed(shift), op.i32ShrU);
                code.push(op.i32Const, 2, op.i32Shl, op.i32Add, op.i32Load, 2, 0, op.localGet, ...unsigned(newerLocal), op.i32Sub, op.i32Const, 0, op.i32GtS);
                if (filter > 0) code.push(op.i32Or);
            }
        };
        /**
         * i32 locals: the row after the current chunk; the row after the current run of passing blocks, both `start`
         * before the first; the current chunk's blocks that pass, a bit each; and two temporaries.
         */
        let chunkEnd = 0;
        let blockEnd = 0;
        let passingBlocks = 0;
        let ahead = 0;
        let skipped = 0;
        const startChunksAndBlocks = (): void => {
            chunkEnd = scratch(i32Type);
            blockEnd = scratch(i32Type);
            passingBlocks = scratch(i32Type);
            ahead = scratch(i32Type);
            skipped = scratch(i32Type);
            code.push(op.localGet, 0, op.localTee, ...unsigned(chunkEnd), op.localSet, ...unsigned(blockEnd));
        };
        const get = (local: number): number[] => [op.localGet, ...unsigned(local)];
        const set = (local: number): number[] => [op.localSet, ...unsigned(local)];
        /** Leaves `min(end, ((row >> shift) + count) << shift)`, with `count` on the stack first. */
        const runEnd = (shift: number, target: number): void => {
            code.push(...get(rowLocal), op.i32Const, ...signed(shift), op.i32ShrU, op.i32Add, op.i32Const, ...signed(shift), op.i32Shl, ...set(target));
            code.push(...get(target), op.localGet, 1, ...get(target), op.localGet, 1, op.i32LtS, op.select, ...set(target));
        };
        const blocksPerChunk = 2 ** (chunkShift - blockShift);
        /**
         * In the outer row loop, at `row`, the first row after the last run of passing blocks: past the current chunk,
         * skips chunks no filter's chunk tick says changed, and notes which blocks of the next one pass, a bit each;
         * then skips the blocks that don't pass, and sets `blockEnd` to the end of the run of blocks that do, which the
         * inner loop runs. A chunk with more than half its blocks passing is one run: ending a run costs more than the
         * eight-row checks spend on a block between runs.
         */
        const findRun = (): void => {
            code.push(...get(rowLocal), ...get(chunkEnd), op.i32GeS, op.if, 0x40);
            code.push(op.i32Const, 1);
            runEnd(chunkShift, chunkEnd);
            anyNewer(filterChunkParameter, chunkShift);
            code.push(op.i32Eqz, op.if, 0x40, ...get(chunkEnd), ...set(rowLocal), op.br, 2, op.end);
            // The chunk's blocks that pass, from its first block, `(row >> chunkShift) << (chunkShift - blockShift)`.
            for (let block = 0; block < blocksPerChunk; block++) {
                for (let filter = 0; filter < filters; filter++) {
                    code.push(...get(filterBlockParameter(filter)), ...get(rowLocal), op.i32Const, ...signed(chunkShift), op.i32ShrU, op.i32Const, ...signed(chunkShift - blockShift), op.i32Shl);
                    code.push(op.i32Const, ...signed(block), op.i32Add, op.i32Const, 2, op.i32Shl, op.i32Add, op.i32Load, 2, 0, op.localGet, ...unsigned(newerLocal), op.i32Sub, op.i32Const, 0, op.i32GtS);
                    if (filter > 0) code.push(op.i32Or);
                }
                if (block > 0) code.push(op.i32Const, ...signed(block), op.i32Shl, ...get(passingBlocks), op.i32Or);
                code.push(...set(passingBlocks));
            }
            code.push(...get(passingBlocks), op.i32Popcnt, op.i32Const, ...signed(blocksPerChunk / 2), op.i32GtS, op.if, 0x40);
            code.push(op.i32Const, ...signed((2 ** blocksPerChunk - 1) | 0), ...set(passingBlocks), op.end);
            code.push(op.end);
            // ahead = passingBlocks >> (row's block in its chunk); none ahead skips the rest of the chunk.
            code.push(...get(passingBlocks), ...get(rowLocal), op.i32Const, ...signed(blockShift), op.i32ShrU, op.i32Const, ...signed(blocksPerChunk - 1), op.i32And, op.i32ShrU, op.localTee, ...unsigned(ahead));
            code.push(op.i32Eqz, op.if, 0x40, ...get(chunkEnd), ...set(rowLocal), op.br, 1, op.end);
            // Skips to the next passing block, then runs to the end of the passing blocks after it.
            code.push(...get(ahead), op.i32Ctz, op.localTee, ...unsigned(skipped), op.if, 0x40);
            code.push(...get(skipped), ...get(rowLocal), op.i32Const, ...signed(blockShift), op.i32ShrU, op.i32Add, op.i32Const, ...signed(blockShift), op.i32Shl, ...set(rowLocal));
            code.push(op.end);
            code.push(...get(ahead), ...get(skipped), op.i32ShrU, op.i32Const, ...signed(-1), op.i32Xor, op.i32Ctz);
            runEnd(blockShift, blockEnd);
            code.push(...get(blockEnd), ...get(chunkEnd), ...get(blockEnd), ...get(chunkEnd), op.i32LtS, op.select, ...set(blockEnd));
            // A row moved to a later block goes round the outer loop, which checks it against `end`.
            code.push(...get(skipped), op.brIf, 0);
        };
        /** Rows an eight-row skip checks at once: two i32x4 loads of each filter's row ticks. */
        const eightRows = 8;
        /**
         * With SIMD, at a row that's a multiple of `eightRows`, skips that many rows when none passes a filter, testing
         * four ticks per comparison. Only aligned rows check, so rows that do pass pay one check per eight.
         */
        const skipEights = (): void => {
            code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, eightRows - 1, op.i32And, op.i32Eqz);
            code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, eightRows, op.i32Add, op.localGet, 1, op.i32LeS, op.i32And, op.if, 0x40);
            for (let filter = 0; filter < filters; filter++) {
                for (let quad = 0; quad < eightRows / 4; quad++) {
                    code.push(op.localGet, ...unsigned(filterRowParameter(filter)), op.localGet, ...unsigned(rowLocal), op.i32Const, 2, op.i32Shl, op.i32Add);
                    code.push(...simd(vop.load), 2, ...unsigned(16 * quad), op.localGet, ...unsigned(newerLocal), ...simd(vop.i32Splat), ...simd(vop.i32Sub), op.i32Const, 0, ...simd(vop.i32Splat), ...simd(vop.i32GtS));
                    if (filter > 0 || quad > 0) code.push(...simd(vop.or));
                }
            }
            code.push(...simd(vop.anyTrue), op.i32Eqz, op.if, 0x40);
            code.push(op.localGet, ...unsigned(rowLocal), op.i32Const, eightRows, op.i32Add, op.localSet, ...unsigned(rowLocal));
            code.push(op.br, 2, op.end, op.end);
        };
        // Scalars are discovered while generating, so code is generated first with locals placed after a provisional scalar count.
        /**
         * `rows`: four rows at a time where every column is dense; `interleaved`: four rows at a time of any layout;
         * `lanes`: fuse statements within each row.
         */
        let fused = false;
        /** Whether lanes mode runs only as whole elements across rows, giving up otherwise. */
        let acrossOnly = false;
        const generate = (scalarCount: number, mode: Mode): void => {
            code.length = 0;
            extraLocals.length = 0;
            rowsLocals.length = 0;
            // With reductions, the partials' address follows the scalars.
            const partialsParameter = parameterCount + scalarCount;
            localBase = partialsParameter + (accumulators.length > 0 ? 1 : 0);
            rowLocal = scratch(i32Type);
            code.push(op.localGet, 0, op.localSet, ...unsigned(rowLocal));
            // The run's tick, as stored: its low 32 bits.
            if (filters > 0 || watching || indexParameters > 0 || columns.some(column => column.component < 0 && column.view === "u32") || lookups.some(lookup => (lookup.written?.length ?? 0) > 0)) {
                tickLocal = scratch(i32Type);
                code.push(op.localGet, 2, ...truncations.i64TruncSatF64U, op.i32WrapI64, op.localSet, ...unsigned(tickLocal));
            }
            if (filters > 0) {
                newerLocal = scratch(i32Type);
                code.push(op.localGet, 3);
                newerThreshold(newerLocal);
            }
            f32Scalars.clear();
            f32ScalarsAt = code.length;
            hoisted.clear();
            hoist(program.body);
            convertArrayParameters();
            accumulators.forEach((accumulator, k) => {
                code.push(op.localGet, ...unsigned(partialsParameter), op.f64Load, 3, ...unsigned(8 * k), op.localSet, ...unsigned(local(accumulator)));
            });
            // Floating-point folds wait on the one before, so consecutive rows fold into one of four lanes in turn:
            // the accumulator, rotated with three more starting at the identity, then combined in a fixed order.
            const lanes = accumulators.map((_, k) => {
                const operator = operators[k];
                const identity = rotated[operator as keyof typeof rotated];
                if (identity === undefined) return null;
                return [0, 1, 2].map(() => {
                    const lane = scratch(f64Type);
                    code.push(op.f64Const, ...float64(identity.value), op.localSet, ...unsigned(lane));
                    return lane;
                });
            });
            handleLocals.clear();
            keyLocals.clear();
            if (lookupParameters > 0) convertLookupParameters();
            if (indexParameters > 0) convertIndexParameters();
            stampRangeChunks();
            if (filters > 0) startChunksAndBlocks();
            /** With change filters, emits one group of rows from the row local, where a run of passing blocks holds one. */
            let filteredGroup: { readonly rows: number; readonly emit: () => void } | null = null;
            if (mode === "rows") {
                if (filters > 0) filteredGroup = { rows: 8, emit: () => filteredEight(vectorLanes, masks => { groupRows = vectorLanes; mask = masks[0] ?? null; rowsGroup(); mask = null; }) };
                else rowsLoop();
            }
            if (mode === "interleaved") interleavedLoop();
            let across = false;
            if (mode === "lanes") {
                const plan = planLanes(true);
                across = acrossElements(plan);
                if (across && filters > 0) filteredGroup = { rows: 8, emit: () => filteredEight(4, masks => elementsGroup(plan, masks)) };
                else if (across) elementsLoop(plan);
                else if (acrossOnly) throw notVectorizable;
            }
            // for (; row < end; row++) { block next { body } }, where with `up` the row and its parent's are rows[n] and parents[n].
            const slot = rowLocal;
            if (upMode) {
                rowLocal = scratch(i32Type);
                parentLocal = scratch(i32Type);
            }
            const scalarRows = !(mode === "lanes" && !wide);
            // Rows one after another, each column's element address steps by its stride from row to row; rows a
            // filter skips or a list names are addressed at each.
            const stepped = scalarRows && filters === 0 && !upMode;
            /**
             * Each column's element address local; a component's columns view its bytes from one address, so its fields
             * of one stride share the local of the first, which owns it.
             */
            const addressLocals: { readonly column: number; readonly own: number; readonly owner: boolean }[] = [];
            {
                const byComponent = new Map<number, { readonly column: number; readonly own: number }>();
                for (const column of columnsUsed(program.body, new Set())) {
                    const { component, stride } = columns[column];
                    const shared = component < 0 ? undefined : byComponent.get(component);
                    if (shared !== undefined && columns[shared.column].stride === stride) {
                        addressLocals.push({ column, own: shared.own, owner: false });
                        continue;
                    }
                    const own = scratch(i32Type);
                    addressLocals.push({ column, own, owner: true });
                    if (component >= 0 && shared === undefined) byComponent.set(component, { column, own });
                }
            }
            const setAddresses = (): void => {
                for (const { column, own, owner } of addressLocals) {
                    if (!owner) continue;
                    address(column);
                    code.push(op.localSet, ...unsigned(own));
                }
            };
            if (stepped) setAddresses();
            code.push(op.block, 0x40, op.loop, 0x40);
            code.push(op.localGet, ...unsigned(slot), op.localGet, 1, op.i32GeS, op.brIf, 1);
            // With change filters, an outer loop finds each run of passing blocks and an inner one runs its rows.
            if (filters > 0) {
                findRun();
                code.push(op.block, 0x40, op.loop, 0x40, ...get(rowLocal), ...get(blockEnd), op.i32GeS, op.brIf, 1);
            }
            if (upMode) {
                code.push(op.localGet, ...unsigned(upParameter(0)), op.localGet, ...unsigned(slot), op.i32Const, 2, op.i32Shl, op.i32Add, op.i32Load, 2, 0, op.localSet, ...unsigned(rowLocal));
                code.push(op.localGet, ...unsigned(upParameter(1)), op.localGet, ...unsigned(slot), op.i32Const, 2, op.i32Shl, op.i32Add, op.i32Load, 2, 0, op.localSet, ...unsigned(parentLocal));
            }
            if (filters > 0 && simdEnabled && !upMode && filteredGroup === null) skipEights();
            // At a row a whole group starts from, aligned so a group lies in one block, the group runs under the
            // rows' mask of passing filters, branch-free; other rows run one at a time.
            if (filters > 0 && filteredGroup !== null) {
                const { rows: count } = filteredGroup;
                filtered = { pending: new Map() };
                code.push(...get(rowLocal), op.i32Const, count - 1, op.i32And, op.i32Eqz);
                code.push(...get(rowLocal), op.i32Const, count, op.i32Add, ...get(blockEnd), op.i32LeS, op.i32And, op.if, 0x40);
                filteredGroup.emit();
                code.push(...get(rowLocal), op.i32Const, count, op.i32Add, op.localSet, ...unsigned(rowLocal));
                // Once its block's groups are done, a block and its chunk are stamped where a group stamped a row.
                if (filtered.pending.size > 0) {
                    code.push(...get(rowLocal), op.i32Const, ...signed(2 ** blockShift - 1), op.i32And, op.i32Eqz);
                    code.push(...get(rowLocal), op.i32Const, count, op.i32Add, ...get(blockEnd), op.i32GtS, op.i32Or, op.if, 0x40);
                    for (const [dense, { local: pending, shift }] of filtered.pending) {
                        code.push(...get(pending), op.if, 0x40);
                        code.push(op.localGet, ...unsigned(columnParameter(dense)), ...get(rowLocal), op.i32Const, 1, op.i32Sub, op.i32Const, ...signed(shift), op.i32ShrU, op.i32Const, 2, op.i32Shl, op.i32Add, op.localGet, ...unsigned(tickLocal), op.i32Store, 2, 0);
                        code.push(op.i32Const, 0, op.localSet, ...unsigned(pending), op.end);
                    }
                    code.push(op.end);
                }
                filtered = null;
                code.push(op.br, 1, op.end);
            }
            code.push(op.block, 0x40);
            // A row that no filter passes goes to the next.
            if (filters > 0) {
                anyNewer(filterRowParameter, 0);
                code.push(op.i32Eqz, op.brIf, 0);
            }
            labels.length = 0;
            labels.push("next");
            // f64 lanes fuse only across rows: within a row the rest run as scalars, as the body computes.
            // A row's statements outside the lanes read its elements' addresses too, as branch-free `if`s select into them.
            if (!scalarRows) {
                setAddresses();
                for (const { column, own } of addressLocals) rowAddresses.set(column, own);
                fused = emitLaneBody() || across;
                rowAddresses.clear();
            }
            else {
                if (mode === "lanes") fused = across;
                // Each column's element address once a row, rather than at every read and store.
                if (!stepped) setAddresses();
                for (const { column, own } of addressLocals) rowAddresses.set(column, own);
                for (const current of program.body) statement(current);
                rowAddresses.clear();
            }
            labels.pop();
            code.push(op.end);
            accumulators.forEach((accumulator, k) => {
                const extra = lanes[k];
                if (extra === null) return;
                const [first, second, third] = extra;
                const own = unsigned(local(accumulator));
                code.push(op.localGet, ...own, op.localGet, ...unsigned(first), op.localSet, ...own);
                code.push(op.localGet, ...unsigned(second), op.localSet, ...unsigned(first), op.localGet, ...unsigned(third), op.localSet, ...unsigned(second));
                code.push(op.localSet, ...unsigned(third));
            });
            if (stepped) {
                for (const { column, own, owner } of addressLocals) {
                    if (owner) code.push(op.localGet, ...unsigned(own), op.i32Const, ...signed(columns[column].stride), op.i32Add, op.localSet, ...unsigned(own));
                }
            }
            code.push(op.localGet, ...unsigned(slot), op.i32Const, 1, op.i32Add, op.localSet, ...unsigned(slot), op.br, 0);
            code.push(op.end, op.end);
            if (filters > 0) code.push(op.br, 0, op.end, op.end);
            rowLocal = slot;
            accumulators.forEach((accumulator, k) => {
                const extra = lanes[k];
                if (extra === null) return;
                const combine = rotated[operators[k] as keyof typeof rotated].combine;
                const [first, second, third] = extra;
                const own = unsigned(local(accumulator));
                code.push(op.localGet, ...own, op.localGet, ...unsigned(first), combine, op.localGet, ...unsigned(second), op.localGet, ...unsigned(third), combine, combine, op.localSet, ...own);
            });
            accumulators.forEach((accumulator, k) => {
                code.push(op.localGet, ...unsigned(partialsParameter), op.localGet, ...unsigned(local(accumulator)), op.f64Store, 3, ...unsigned(8 * k));
            });
            // Each value the same for every row that f32 arithmetic reads, converted once a call, before the rows.
            code.splice(f32ScalarsAt, 0, ...[...f32Scalars.values()].flatMap(({ parameter, local: own }) => [op.localGet, ...unsigned(parameter), op.f32DemoteF64, op.localSet, ...unsigned(own)]));
            // The function's end.
            code.push(op.end);
        };
        // Across-rows mode doesn't filter rows, so filtered kernels fuse within rows instead.
        // Accumulators carry from row to row, which neither SIMD mode keeps.
        // Listed rows aren't consecutive, so `up` programs run one row at a time.
        // Within a row, f64 lanes would split a component's leaves across vectors, so filtered kernels at the body's
        // precision run one row at a time.
        let mode: Mode = !simdEnabled || accumulators.length > 0 || upMode ? "scalar" : "rows";
        // A SIMD mode throws `notVectorizable` for a program it can't run, and the next is tried.
        // Whole elements across rows, where the plan covers the body, outrun interleaved rows, which outrun fusing within rows.
        // Filtered rows run across rows under the mask of those passing, or fuse within each row.
        const candidates: readonly (readonly [Mode, boolean])[] = mode === "scalar" ? [[mode, false]]
            : filters > 0 ? [["rows", false], ["lanes", true], ["lanes", false]]
            : [["rows", false], ["lanes", true], ["interleaved", false], ["lanes", false]];
        for (let k = 0; k < candidates.length; k++) {
            [mode, acrossOnly] = candidates[k] ?? ["scalar", false];
            try {
                generate(0, mode);
                break;
            }
            catch (error) {
                if (error !== notVectorizable || k === candidates.length - 1) throw error;
            }
        }
        if (mode === "lanes" && !fused) {
            mode = "scalar";
            generate(0, mode);
        }
        const discovered = scalars.length;
        generate(discovered, mode);
        if (scalars.length !== discovered) throw unsupported("its resource and input values differ between passes");
        const vectorized = mode !== "scalar";

        /** The custom section naming the function, its imports, and each parameter and local the generator knows the role of. */
        const nameSection = (): number[] => {
            const parameterNames = ["start", "end", "tick", "lastRun", ...columns.map((_, k) => `c${k}`)];
            for (const part of ["Rows", "Chunks", "Blocks"]) for (let filter = 0; filter < filters; filter++) parameterNames.push(`filter${filter}${part}`);
            if (lookupParameters > 0) {
                parameterNames.push("entityArchetypes", "entityRows", "entityGenerations", "entityCount");
                lookups.forEach((_, k) => parameterNames.push(`l${k}Directory`, `l${k}Records`));
                if (watching) parameterNames.push("lookupsSince");
            }
            for (let lookup = 0; lookup < lookups.length; lookup++) {
                const index = indexLookups[lookup];
                if (index !== null && index !== undefined) for (let k = 0; k < indexParameterCount(index); k++) parameterNames.push(`l${lookup}Index${k}`);
            }
            if (upMode) parameterNames.push("rows", "parents", "found", ...upColumns.map((_, k) => `u${k}`));
            for (const scalar of scalars) parameterNames.push(identifierOf(scalar.source === "args" ? ["input", ...scalar.path].join("_") : [`${scalar.source === "shared" ? "shared" : "r"}${scalar.index}`, ...scalar.path].join("_")));
            if (accumulators.length > 0) parameterNames.push("partials");
            const localNames = [
                ...parameterNames,
                ...Array.from({ length: program.locals }, (_, k) => identifierOf(program.names?.[k] ?? `t_${k}`)),
                ...extraLocals.map((_, k) => k === 0 ? "row" : `s${k}`),
            ];
            const functions = [...imports.map((functionName, k) => [...unsigned(k), ...name(functionName)]), [...unsigned(imports.length), ...name("run")]];
            const locals = [[...unsigned(imports.length), ...vector(localNames.map((localName, k) => [...unsigned(k), ...name(localName)]))]];
            // Subsections have a section's form: function names (1), then local names (2).
            return section(0, [...name("name"), ...section(1, vector(functions)), ...section(2, vector(locals))]);
        };
        const parameterTypes = [i32Type, i32Type, f64Type, f64Type, ...columns.map(() => i32Type), ...new Array<number>(3 * filters).fill(i32Type), ...new Array<number>(lookupParameters).fill(f64Type), ...new Array<number>(indexParameters).fill(f64Type), ...new Array<number>(upParameters).fill(i32Type), ...scalars.map(() => f64Type), ...accumulators.length > 0 ? [i32Type] : []];
        const localTypesList = Array.from({ length: program.locals }, (_, k) => wideLocals[k] ? i64Type : integerLocal(k) === null && !booleanLocals[k] ? f64Type : i32Type);
        // Locals in order: program locals, then extras in creation order; the row index was the first extra.
        const declared = [...localTypesList.map(type => [1, type]), ...extraLocals.map(type => [1, type])];
        const body = [...vector(declared.map(([count, type]) => [...unsigned(count), type])), ...code];
        const types = [
            [0x60, ...vector(parameterTypes.map(type => [type])), ...vector([])],
            [0x60, ...vector([[f64Type], [f64Type]]), ...vector([[f64Type]])],
        ];
        const importEntries = [
            [...name("env"), ...name("memory"), 0x02, 0x03, ...unsigned(1), ...unsigned(65536)],
            ...imports.map(functionName => [...name("math"), ...name(functionName), 0x00, ...unsigned(1)]),
        ];
        const bytes = new Uint8Array([
            0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
            ...section(1, vector(types)),
            ...section(2, vector(importEntries)),
            ...section(3, vector([unsigned(0)])),
            ...section(7, vector([[...name("run"), 0x00, ...unsigned(imports.length)]])),
            ...section(10, vector([[...unsigned(body.length), ...body]])),
            ...named ? nameSection() : [],
        ]);
        return { bytes, scalars, imports, vectorized, lanes: !vectorized ? null : mode === "interleaved" ? "interleaved" : wide ? "f64" : "f32" };
    }
    catch (error) {
        const reason = typeof error === "object" && error !== null ? reasons.get(error) : undefined;
        if (reason !== undefined) return reason;
        throw error;
    }
};

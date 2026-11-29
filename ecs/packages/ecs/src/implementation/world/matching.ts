// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Path, Views } from '../../interface/registry/layout.js';
import { samePath } from '../../interface/registry/layout.js';
import { matchesSchema } from '../../interface/registry/schemas.js';
import type { Schema } from '../../interface/schema/schema.js';
import type { Archetype, Storage } from './archetype.js';
import { readCell } from './cells.js';
import { compareStrings } from './index-keys.js';

/** The operators of a comparison. */
const operators = new Set(["==", "!=", "<", "<=", ">", ">="]);

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } => typeof value === "object" && value !== null && !Array.isArray(value);

type Scalar = number | string | boolean;

const isScalar = (value: unknown): value is Scalar => typeof value === "number" || typeof value === "string" || typeof value === "boolean";

const isComparison = (value: unknown): value is { readonly [operator: string]: Scalar } =>
    isRecord(value) && Object.keys(value).length > 0 && Object.entries(value).every(([operator, operand]) => operators.has(operator) && isScalar(operand));

/** Two scalars in order: numbers numerically, booleans false first, strings by code point; NaN against anything is unordered. */
const compareScalars = (a: Scalar, b: Scalar): number => {
    if (typeof a === "string" && typeof b === "string") return compareStrings(a, b);
    const x = Number(a);
    const y = Number(b);
    return x < y ? -1 : x > y ? 1 : x === y ? 0 : NaN;
};

/** Whether `value` passes `comparison`, each operator it gives. */
const passes = (value: unknown, comparison: { readonly [operator: string]: Scalar }): boolean => {
    if (!isScalar(value)) return false;
    for (const operator in comparison) {
        const order = compareScalars(value, comparison[operator]);
        switch (operator) {
            case "==": if (!(order === 0)) return false; break;
            case "!=": if (order === 0) return false; break;
            case "<": if (!(order < 0)) return false; break;
            case "<=": if (!(order <= 0)) return false; break;
            case ">": if (!(order > 0)) return false; break;
            default: if (!(order >= 0)) return false;
        }
    }
    return true;
};

/** Whether `matching` is or holds a Set or Map, whose contents a match can't name. */
export const holdsCollection = (matching: unknown): boolean =>
    matching instanceof Set || matching instanceof Map || (typeof matching === "object" && matching !== null && !ArrayBuffer.isView(matching) && Object.values(matching).some(holdsCollection));

/**
 * Whether a value matches `matching`, a row query's match of it: a scalar its comparison, a struct or tuple its
 * members', an array given whole an array of its length.
 */
export const matchesValue = (value: unknown, matching: unknown): boolean => {
    if (isComparison(matching)) return passes(value, matching);
    if (typeof matching === "object" && matching !== null && typeof value === "object" && value !== null) {
        if (Array.isArray(matching) && Reflect.get(value, "length") !== matching.length) return false;
        for (const key of Object.keys(matching)) if (!matchesValue(Reflect.get(value, key), Reflect.get(matching, key))) return false;
        return true;
    }
    return value === matching;
};

/** A test of one scalar leaf of a row: the leaf's place, and the value or comparison it matches. */
type LeafTest = { readonly path: Path; readonly matching: unknown };

/** The leaf tests a match of a linear component makes, by the paths of its scalars. */
const leafTestsOf = (matching: unknown, path: Path, tests: LeafTest[]): void => {
    if (typeof matching === "object" && matching !== null && !isComparison(matching)) {
        for (const key of Object.keys(matching)) leafTestsOf(Reflect.get(matching, key), [...path, Array.isArray(matching) || /^\d+$/.test(key) ? Number(key) : key], tests);
        return;
    }
    tests.push({ path, matching });
};

/** Whether a row of an archetype matches: a test of its values, made for the archetype once. */
export type RowTest = (row: number) => boolean;

/**
 * A comparison as numbers a row's stored value is compared with, each one not given open: `"=="` is both `">="` and
 * `"<="`, and `"!="` is NaN, which no value equals, when not given.
 */
type Bounds = { readonly above: number; readonly from: number; readonly below: number; readonly to: number; readonly not: number };

/** A comparison of a leaf a view stores as numbers, booleans as 0 and 1; null for one of strings, which a view doesn't hold. */
const boundsOf = (comparison: { readonly [operator: string]: Scalar }): Bounds | null => {
    const numbers: { [operator: string]: number } = {};
    for (const operator in comparison) {
        const operand = comparison[operator];
        if (typeof operand === "string") return null;
        numbers[operator] = Number(operand);
    }
    const equal = numbers["=="];
    return {
        above: numbers[">"] ?? -Infinity, from: Math.max(numbers[">="] ?? -Infinity, equal ?? -Infinity),
        below: numbers["<"] ?? Infinity, to: Math.min(numbers["<="] ?? Infinity, equal ?? Infinity), not: numbers["!="] ?? NaN,
    };
};

/** One leaf a row test reads: its view and place in it, and the value it equals or the bounds it passes. */
type LeafRead = { readonly array: Views[keyof Views]; readonly stride: number; readonly offset: number; readonly boolean: boolean; readonly bounds: Bounds | null; readonly equals: unknown };

/** A row test reading each leaf straight from its view, comparing as JS compares the value read, or null for a layout it can't. */
const linearTest = (storage: Storage, tests: readonly LeafTest[]): RowTest | null => {
    const { layout } = storage;
    if (layout.kind !== "linear") return null;
    const reads: LeafRead[] = [];
    for (const { path, matching } of tests) {
        const leaf = layout.leaves.find(candidate => samePath(candidate.path, path));
        if (leaf === undefined) return null;
        const bounds = isComparison(matching) ? boundsOf(matching) : null;
        if (bounds === null && isComparison(matching)) return null;
        reads.push({ array: storage.views[leaf.view], stride: leaf.unitStride, offset: leaf.unitOffset, boolean: leaf.scalar === "boolean", bounds, equals: matching });
    }
    return row => {
        for (let k = 0; k < reads.length; k++) {
            const { array, stride, offset, boolean, bounds, equals } = reads[k];
            const stored = array[row * stride + offset];
            if (bounds !== null) {
                if (!(stored > bounds.above && stored >= bounds.from && stored < bounds.below && stored <= bounds.to && stored !== bounds.not)) return false;
            }
            else if ((boolean ? stored !== 0 : stored) !== equals) return false;
        }
        return true;
    };
};

/**
 * What a `despawnWhere`'s `where` tests: of each archetype, whether its shared values match, and a test of its rows'
 * values where it names other components, made from the archetype's storages when it's tested; null for an
 * archetype whose rows all pass.
 */
export type DespawnMatch = {
    readonly archetype: (archetype: Archetype) => boolean;
    readonly rows: ((archetype: Archetype) => RowTest) | null;
    /** By component id, what its value matches, to test an entity whose values the sync point's commands give. */
    readonly values: ReadonlyMap<number, unknown>;
};

/**
 * A `despawnWhere`'s test from what each component it names matches, by component id: shared components' by their
 * archetype's value, those of `exact` through `sharedHolds`, which tests the values they give as interned, the rest by
 * each row's.
 */
export const despawnMatchOf = (matched: ReadonlyMap<number, unknown>, shared: ReadonlySet<number>, exact: ReadonlySet<number>, sharedHolds: ((archetype: Archetype) => boolean) | null): DespawnMatch => {
    const sharedMatched = [...matched].filter(([id]) => shared.has(id) && !exact.has(id));
    const rowMatched = [...matched].filter(([id]) => !shared.has(id));
    const archetype = (candidate: Archetype): boolean => {
        if (sharedHolds !== null && !sharedHolds(candidate)) return false;
        for (const [id, matching] of sharedMatched) {
            const layout = candidate.storageById[id]?.layout;
            if (layout === undefined || layout.kind !== "constant" || !matchesValue(layout.value, matching)) return false;
        }
        return true;
    };
    const rows = rowMatched.length === 0 ? null : (candidate: Archetype): RowTest => {
        const tests: RowTest[] = [];
        for (const [id, matching] of rowMatched) {
            const storage = candidate.storageById[id];
            if (storage === undefined) return () => false;
            const leaves: LeafTest[] = [];
            leafTestsOf(matching, [], leaves);
            tests.push(linearTest(storage, leaves) ?? (row => matchesValue(readCell(storage, row), matching)));
        }
        if (tests.length === 1) return tests[0];
        return row => {
            for (let t = 0; t < tests.length; t++) if (!tests[t](row)) return false;
            return true;
        };
    };
    return { archetype, rows, values: matched };
};

/** Whether a command's value is a `despawnWhere`'s match, which only `despawnMatchOf` makes. */
export const isDespawnMatch = (value: unknown): value is DespawnMatch =>
    typeof value === "object" && value !== null && "archetype" in value && typeof value.archetype === "function" && "rows" in value && "values" in value && value.values instanceof Map;

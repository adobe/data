// © 2026 Adobe. MIT License. See /LICENSE for details.
import { blockShift, chunkShift, type Program } from '../world/kernel.js';
import { printNumber } from './print.js';
import type { Unit } from './unit.js';

/** A leaf a lookup by entity reads, `v${index}` in the code: its read and path. */
export type LookupLeaf = { readonly lookup: number; readonly read: number; readonly path: readonly (number | string)[]; root: boolean };

/**
 * A row body as JS, printed from its `Program` rather than its statements, so a lookup by entity reads the leaves its
 * body reads straight from the views of the components it found, as the WASM does, instead of making their values:
 * `f${handle}` is the row a find found, or -1, and `g${handle}` the storages of its archetype's components it reads.
 * `leaves` collects the leaves read, each `lv${k}`, `lu${k}`, `lo${k}` and `lb${k}` in the code: its view, stride and
 * offset in units, and whether it's a boolean. Null for a program reading anything it doesn't print.
 */
export const printProgram = (unit: Unit, program: Program, handleLookups: ReadonlyMap<number, number>, leaves: LookupLeaf[]): string | null => {
    const labels: { readonly name: string; readonly loop: boolean }[] = [];
    let label = 0;
    /** A leaf's number; `root` where only a truthiness test reads it, which a struct, with none, passes. */
    const leafOf = (lookup: number, read: number, path: readonly (number | string)[], root = false): number => {
        const key = JSON.stringify([lookup, read, path]);
        const at = leaves.findIndex(leaf => JSON.stringify([leaf.lookup, leaf.read, leaf.path]) === key);
        if (at >= 0) {
            const found = leaves[at];
            if (found !== undefined) found.root &&= root;
            return at;
        }
        leaves.push({ lookup, read, path, root });
        return leaves.length - 1;
    };
    let unsupported = false;
    const local = (index: number): string => `p${index}`;
    const expression = (node: Program.Expression): string => {
        switch (node.kind) {
            case "number": return printNumber(node.value);
            case "boolean": return String(node.value);
            case "column": {
                if (unit.columnIndex.get("entity") === node.column) return `c${node.column}[x${node.column}]`;
                unit.booleans.add(node.column);
                return `(b${node.column} ? c${node.column}[x${node.column}] !== 0 : c${node.column}[x${node.column}])`;
            }
            case "resource": return `r${node.index}${node.path.map(key => `[${JSON.stringify(key)}]`).join("")}`;
            case "resourceElement": return `r${node.index}[${expression(node.element)}]`;
            case "args": return `args${node.path.map(key => `[${JSON.stringify(key)}]`).join("")}`;
            case "shared": return `h${node.index}${node.path.map(key => `[${JSON.stringify(key)}]`).join("")}`;
            case "local": return local(node.local);
            case "unary": return `(${node.operator}${expression(node.operand)})`;
            case "binary": return `(${expression(node.left)} ${node.operator} ${expression(node.right)})`;
            case "logical": return `(${expression(node.left)} ${node.operator} ${expression(node.right)})`;
            case "conditional": return `(${expression(node.test)} ? ${expression(node.consequent)} : ${expression(node.alternate)})`;
            case "math": return `Math.${node.name}(${node.arguments.map(expression).join(", ")})`;
            case "lane": return expression(node.value);
            case "found": return `(f${node.handle} >= 0)`;
            case "lookupHas": return `(f${node.handle} >= 0 && g${node.handle}[${node.read}] !== undefined)`;
            case "lookupLeaf": return leafRead(node.handle, node.read, node.path);
            case "lookupTruthy": {
                const lookup = handleLookups.get(node.handle) ?? -1;
                const k = leafOf(lookup, node.read, [], true);
                // A struct's value, with no leaf at its root, is an object, which is truthy.
                return `(f${node.handle} >= 0 && g${node.handle}[${node.read}] !== undefined && (lv${k} === null || Boolean(${leafRead(node.handle, node.read, [], true)})))`;
            }
            default:
                unsupported = true;
                return "undefined";
        }
    };
    /** By handle, the leaves read through it, each held as `a${handle}_${leaf}`: its view, kept while the archetype is. */
    const viewsRead = new Map<number, Map<number, number>>();
    const leafRead = (handle: number, read: number, path: readonly (number | string)[], root = false): string => {
        const k = leafOf(handleLookups.get(handle) ?? -1, read, path, root);
        let held = viewsRead.get(handle);
        if (held === undefined) viewsRead.set(handle, held = new Map());
        held.set(k, read);
        const value = `a${handle}_${k}[f${handle} * lu${k} + lo${k}]`;
        // Not found reads NaN, as the WASM does.
        return `(f${handle} >= 0 ? (lb${k} ? ${value} !== 0 : ${value}) : NaN)`;
    };
    const statements = (body: readonly Program.Statement[]): string => body.map(statement).join("\n");
    const statement = (node: Program.Statement): string => {
        switch (node.kind) {
            case "set": return `${local(node.local)} = ${expression(node.value)};`;
            case "store": return `c${node.column}[x${node.column}] = ${expression(node.value)};`;
            case "resourceStore": return `r${node.index}[${expression(node.element)}] = ${expression(node.value)};`;
            case "stamp": {
                const row = `c${node.column}[x${node.column}] = tick;`;
                return unit.stampedPerCall.has(node.chunks) ? row : `${row}\nc${node.blocks}[i >> ${blockShift}] = tick;\nc${node.chunks}[i >> ${chunkShift}] = tick;`;
            }
            case "if": return `if (${expression(node.test)}) {\n${statements(node.consequent)}\n} else {\n${statements(node.alternate)}\n}`;
            case "block": case "loop": {
                const name = `program_${label++}`;
                labels.push({ name, loop: node.kind === "loop" });
                const body = statements(node.body);
                labels.pop();
                return node.kind === "block" ? `${name}: {\n${body}\n}` : `${name}: for (;;) {\n${body}\nbreak ${name};\n}`;
            }
            case "branch": case "branchIf": {
                const target = labels[labels.length - 1 - node.depth];
                if (target === undefined) {
                    unsupported = true;
                    return "";
                }
                const jump = `${target.loop ? "continue" : "break"} ${target.name};`;
                return node.kind === "branch" ? jump : `if (${expression(node.test)}) ${jump}`;
            }
            case "next": return "continue rows;";
            case "intrinsic": return statements(node.body);
            case "lookupStore": {
                const k = leafOf(handleLookups.get(node.handle) ?? -1, node.read, node.path);
                let held = viewsRead.get(node.handle);
                if (held === undefined) viewsRead.set(node.handle, held = new Map());
                held.set(k, node.read);
                return `if (f${node.handle} >= 0) a${node.handle}_${k}[f${node.handle} * lu${k} + lo${k}] = ${expression(node.value)};`;
            }
            case "lookupStamp": return `if (f${node.handle} >= 0) l${handleLookups.get(node.handle) ?? -1}.stampAt(g${node.handle}[${node.read}], f${node.handle}, tick);`;
            case "find": {
                const handle = node.handle;
                return `f${handle} = l${node.lookup}.find(${expression(node.entity)});\n/*views ${handle}*/`;
            }
            default:
                unsupported = true;
                return "";
        }
    };
    const reductions = new Set(program.reductions ?? []);
    // A find's storages, and the views of each leaf read through it, are taken again only where its archetype changed.
    const body = statements(program.body).replace(/\/\*views (\d+)\*\//g, (_, at: string) => {
        const handle = Number(at);
        const held = [...viewsRead.get(handle) ?? []];
        const views = held.map(([k, read]) => `a${handle}_${k} = g${handle}[${read}] === undefined ? noView : g${handle}[${read}].views[lv${k}];`);
        return `if (f${handle} >= 0 && l${handleLookups.get(handle) ?? -1}.matcher.storages !== g${handle}) { g${handle} = l${handleLookups.get(handle) ?? -1}.matcher.storages; ${views.join(" ")} }`;
    });
    if (unsupported) return null;
    const handles = Array.from({ length: program.handles ?? 0 }, (_, handle) => `f${handle} = -1;`);
    const locals = Array.from({ length: program.locals }, (_, index) => index).filter(index => !reductions.has(index)).map(index => `let ${local(index)} = 0;`);
    return [...handles, ...locals, body].join("\n");
};

/** What the loop a `printProgram` body runs in declares before it, for its handles: their storages and views. */
export const programDeclarations = (program: Program, leaves: readonly LookupLeaf[]): string =>
    Array.from({ length: program.handles ?? 0 }, (_, handle) => [`let f${handle} = -1, g${handle} = noStorages;`, ...leaves.map((_, k) => `let a${handle}_${k} = noView;`)].join(" ")).join("\n");

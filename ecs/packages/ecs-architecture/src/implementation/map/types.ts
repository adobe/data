// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import { bindingOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { docOf, lineOf, textOf, type Module } from '../syntax.js';
import type { FieldSummary } from './folders.js';

/** A type as written, without `readonly`, as every value the map shows is immutable. */
export const plain = (type: string): string => type.replace(/\breadonly\s+/g, '');

/** An object type a name stands for: its members, in the file declaring them, and its expansion, `{ start: number; end: number }`. */
export type NamedType = { readonly fields: readonly FieldSummary[]; readonly expanded: string };

/** The members of the object type the alias or interface `name` of a module declares, or the name of the type it aliases. */
const declaredIn = (module: Module, name: string): readonly ESTree.TSSignature[] | ESTree.TSTypeReference | undefined => {
    for (const statement of module.program.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
        if (declaration?.type === 'TSInterfaceDeclaration' && declaration.id.name === name) return declaration.body.body;
        if (declaration?.type !== 'TSTypeAliasDeclaration' || declaration.id.name !== name) continue;
        const type = declaration.typeAnnotation;
        return type.type === 'TSTypeLiteral' ? type.members : type.type === 'TSTypeReference' ? type : undefined;
    }
    return undefined;
};

/**
 * The fields of a type literal's members in `file`, each by its type as written, without `readonly`, and the expansion
 * of a type naming an object type of the app, `levels` deep.
 */
export const fieldsOf = (graph: Graph, file: string, members: readonly ESTree.TSSignature[], levels = 2): FieldSummary[] => members.flatMap(member => {
    if (member.type !== 'TSPropertySignature' || member.typeAnnotation === null) return [];
    const module = graph.moduleOf(file);
    const name = member.key.type === 'Identifier' ? member.key.name : member.key.type === 'Literal' ? String(member.key.value) : undefined;
    const type = member.typeAnnotation.typeAnnotation;
    const named = levels > 0 ? namedTypeOf(graph, file, type, levels) : undefined;
    return name === undefined ? [] : [{
        name, optional: member.optional, type: plain(textOf(module, type)), ...(named === undefined ? {} : { expanded: named.expanded }),
        doc: docOf(module, member), file, line: lineOf(module, member),
    }];
});

/** The expansion of an object type's fields: `{ start: number; end?: number }`. */
const expansionOf = (fields: readonly FieldSummary[]): string =>
    fields.length === 0 ? '{}' : `{ ${fields.map(field => `${field.name}${field.optional ? '?' : ''}: ${field.type}`).join('; ')} }`;

/**
 * The object type a type reference names in `file`: a type alias or interface of the app's own files, followed through
 * imports and through aliases of other names, up to two of them; its fields' own named types expanded too, `levels` deep.
 */
export const namedTypeOf = (graph: Graph, file: string, type: ESTree.TSType, levels = 2, aliases = 2): NamedType | undefined => {
    if (type.type !== 'TSTypeReference' || type.typeName.type !== 'Identifier' || type.typeArguments != null) return undefined;
    const origin = bindingOrigin(graph, file, type.typeName.name);
    if (origin === undefined || !graph.tsPaths.includes(origin.file)) return undefined;
    const declared = declaredIn(graph.moduleOf(origin.file), origin.name);
    if (declared === undefined) return undefined;
    if (!Array.isArray(declared)) return aliases > 1 && 'type' in declared ? namedTypeOf(graph, origin.file, declared, levels, aliases - 1) : undefined;
    const fields = fieldsOf(graph, origin.file, declared, levels - 1);
    return { fields, expanded: expansionOf(fields) };
};

/** A type's text as written, without `readonly`, and its expansion where it names an object type of the app. */
export const typeOf = (graph: Graph, file: string, module: Module, type: ESTree.TSType): { readonly type: string; readonly expanded?: string } => {
    const named = namedTypeOf(graph, file, type);
    return { type: plain(textOf(module, type)), ...(named === undefined ? {} : { expanded: named.expanded }) };
};

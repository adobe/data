// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { ElementSummary } from '../../map.js';
import { bindingOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { docOf, lineOf, statementOf, textOf, walk, type Module } from '../syntax.js';

type Property = ElementSummary['properties'][number];

/** The class `name` declares in a module, exported or not. */
const classIn = (module: Module, name: string): ESTree.Class | undefined => {
    for (const statement of module.program.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement;
        if (declaration?.type === 'ClassDeclaration' && declaration.id?.name === name) return declaration;
    }
    return undefined;
};

/**
 * The properties a class's code may set, its superclasses' first: each public setter, by its value's type, and each
 * public field that isn't `readonly`, by its declared type.
 */
const propertiesOf = (graph: Graph, file: string, name: string, seen = new Set<string>()): Property[] => {
    if (seen.has(`${file}#${name}`)) return [];
    seen.add(`${file}#${name}`);
    const module = graph.moduleOf(file);
    const declaration = classIn(module, name);
    if (declaration === undefined) return [];
    const inherited = declaration.superClass?.type === 'Identifier' ? bindingOrigin(graph, file, declaration.superClass.name) : undefined;
    const properties = new Map<string, Property>();
    for (const property of inherited === undefined ? [] : propertiesOf(graph, inherited.file, inherited.name, seen)) properties.set(property.name, property);
    for (const member of declaration.body.body) {
        if (member.type === 'MethodDefinition' && member.kind === 'set' && !member.static && member.key.type === 'Identifier') {
            const parameter = member.value.params[0];
            const annotation = parameter !== undefined && 'typeAnnotation' in parameter ? parameter.typeAnnotation : null;
            properties.set(member.key.name, { name: member.key.name, type: annotation ? textOf(module, annotation.typeAnnotation) : 'unknown', doc: docOf(module, member) || (properties.get(member.key.name)?.doc ?? ''), file, line: lineOf(module, member) });
        }
        else if (member.type === 'PropertyDefinition' && !member.static && !member.readonly && member.key.type === 'Identifier'
            && member.accessibility !== 'private' && member.accessibility !== 'protected') {
            properties.set(member.key.name, { name: member.key.name, type: member.typeAnnotation ? textOf(module, member.typeAnnotation.typeAnnotation) : 'unknown', doc: docOf(module, member), file, line: lineOf(module, member) });
        }
    }
    return [...properties.values()];
};

/** The tag each class a module names in `HTMLElementTagNameMap` is defined as, by the class's name. */
const tagsIn = (module: Module): Map<string, string> => {
    const tags = new Map<string, string>();
    walk(module, node => {
        if (node.type !== 'TSInterfaceDeclaration' || node.id.name !== 'HTMLElementTagNameMap') return;
        for (const member of node.body.body) {
            if (member.type !== 'TSPropertySignature' || member.key.type !== 'Literal' || typeof member.key.value !== 'string') continue;
            const type = member.typeAnnotation?.typeAnnotation;
            if (type?.type === 'TSTypeReference' && type.typeName.type === 'Identifier') tags.set(type.typeName.name, member.key.value);
        }
    });
    return tags;
};

/** The custom elements a file exports: each class extending another, with the properties its code may set. */
export const elementsOf = (graph: Graph, file: string): ElementSummary[] => {
    const module = graph.moduleOf(file);
    const tags = tagsIn(module);
    return module.program.body.flatMap((statement): ElementSummary[] => {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : undefined;
        if (declaration?.type !== 'ClassDeclaration' || declaration.id === null || declaration.superClass === null) return [];
        const name = declaration.id.name;
        const tag = tags.get(name);
        return [{ name, ...(tag === undefined ? {} : { tag }), doc: docOf(module, statementOf(module, declaration)), line: lineOf(module, declaration), properties: propertiesOf(graph, file, name), file }];
    });
};

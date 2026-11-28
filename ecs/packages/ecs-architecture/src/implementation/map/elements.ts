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

type Event = ElementSummary['events'][number];

/** The detail an event's type carries: `T` of `CustomEvent<T>`, else the type as written. */
const detailOf = (module: Module, type: ESTree.TSType): string =>
    type.type === 'TSTypeReference' && type.typeName.type === 'Identifier' && type.typeName.name === 'CustomEvent' && type.typeArguments?.params[0] !== undefined
        ? textOf(module, type.typeArguments.params[0]) : textOf(module, type);

/** The events a module adds to `HTMLElementEventMap`: its own members, and those of the event maps it extends there. */
const eventsIn = (module: Module, file: string): Event[] => {
    const events: Event[] = [];
    const add = (members: readonly ESTree.TSSignature[]): void => {
        for (const member of members) {
            if (member.type !== 'TSPropertySignature' || member.key.type !== 'Literal' || typeof member.key.value !== 'string' || member.typeAnnotation === null) continue;
            events.push({ name: member.key.value, detail: detailOf(module, member.typeAnnotation.typeAnnotation), doc: docOf(module, member), file, line: lineOf(module, member) });
        }
    };
    /** The members of the type literal a type alias or interface of the module named `name` declares. */
    const membersOf = (name: string): readonly ESTree.TSSignature[] => {
        let found: readonly ESTree.TSSignature[] = [];
        walk(module, node => {
            if (node.type === 'TSTypeAliasDeclaration' && node.id.name === name && node.typeAnnotation.type === 'TSTypeLiteral') found = node.typeAnnotation.members;
            else if (node.type === 'TSInterfaceDeclaration' && node.id.name === name) found = node.body.body;
        });
        return found;
    };
    walk(module, node => {
        if (node.type !== 'TSInterfaceDeclaration' || node.id.name !== 'HTMLElementEventMap') return;
        add(node.body.body);
        for (const heritage of node.extends) if (heritage.expression.type === 'Identifier') add(membersOf(heritage.expression.name));
    });
    return events;
};

/**
 * The custom elements a file exports: each class extending another, with the properties its code may set and the
 * events its file, and its superclasses' files, add to `HTMLElementEventMap`, which it dispatches.
 */
export const elementsOf = (graph: Graph, file: string): ElementSummary[] => {
    const module = graph.moduleOf(file);
    const tags = tagsIn(module);
    /** The events of a class's file and of its superclasses' files. */
    const eventsOf = (classFile: string, name: string, seen = new Set<string>()): Event[] => {
        if (seen.has(classFile)) return [];
        seen.add(classFile);
        const declaration = classIn(graph.moduleOf(classFile), name);
        const inherited = declaration?.superClass?.type === 'Identifier' ? bindingOrigin(graph, classFile, declaration.superClass.name) : undefined;
        const own = eventsIn(graph.moduleOf(classFile), classFile);
        const names = new Set(own.map(event => event.name));
        return [...(inherited === undefined ? [] : eventsOf(inherited.file, inherited.name, seen).filter(event => !names.has(event.name))), ...own];
    };
    return module.program.body.flatMap((statement): ElementSummary[] => {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : undefined;
        if (declaration?.type !== 'ClassDeclaration' || declaration.id === null || declaration.superClass === null) return [];
        const name = declaration.id.name;
        const tag = tags.get(name);
        return [{ name, ...(tag === undefined ? {} : { tag }), doc: docOf(module, statementOf(module, declaration)), line: lineOf(module, declaration), properties: propertiesOf(graph, file, name), events: eventsOf(file, name), file }];
    });
};

// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isTest, isTestFeature, isWithin, type Graph } from '../graph.js';
import { exportedVariables, isLocal, textOf, walk, type Module, type Node } from '../syntax.js';
import { archetypesOf } from '../map/archetypes.js';
import { declarationsOf } from '../map/declarations.js';
import { keysInNode } from '../map/keys.js';
import { declaratorIn } from '../map/systems.js';
import type { Context } from './context.js';
import { bindingOrigin, memberOrigin, type Origin } from './systems.js';

/** An archetype's TypeSpace: its name and folder, its components and the indexes it declares, each by `file#name`. */
type Owner = { readonly name: string; readonly component: string; readonly components: ReadonlySet<string>; readonly indexes: ReadonlySet<string> };

/** The declarations whose kind decides what they belong to: systems, and indexes. */
const ownedKind = (module: Module, init: Node | null | undefined): 'system' | 'index' | undefined => {
    if (init?.type !== 'CallExpression') return undefined;
    const callee = textOf(module, init.callee);
    if (/(^|\.)Index\.create$/.test(callee)) return 'index';
    if (!/(^|\.)System\.(create|render|entered|exited)$/.test(callee)) return undefined;
    // A composite only lists systems: what it runs is theirs.
    const first = init.arguments[0];
    const composite = first?.type === 'ArrayExpression' || (first?.type === 'ObjectExpression' && first.properties.some(property =>
        property.type === 'Property' && !property.computed && property.key.type === 'Identifier' && property.key.name === 'systems'));
    return composite ? undefined : 'system';
};

/**
 * An archetype's operations live in its TypeSpace: a system or index whose queries, lookups and indexes use only the
 * components of one archetype's TypeSpace, and indexes it declares, is a member of it, the smallest one where an
 * archetype extends another; outside its layer, a TypeSpace owns nothing.
 */
export const checkArchetypeOwnership = ({ graph, violate }: Context): void => {
    const owners = ownersOf(graph);
    if (owners.length === 0) return;
    const keysOf = keysInNode(graph);
    const resources = resourceKeys(graph);
    for (const file of graph.tsPaths) {
        const component = graph.componentOf(file);
        if (component === undefined || isTest(file) || isTestFeature(component) || file.endsWith('.d.ts')) continue;
        const module = graph.moduleOf(file);
        for (const variable of exportedVariables(module)) {
            for (const declarator of variable.declarations) {
                const kind = ownedKind(module, declarator.init);
                if (kind === undefined || declarator.id.type !== 'Identifier' || declarator.init === null || declarator.init === undefined) continue;
                const keys = keysOf(file, declarator.init);
                const indexes = indexesIn(graph, file, module, declarator.init);
                if (keys.length === 0 || keys.some(key => resources.has(key))) continue;
                const owner = owners
                    .filter(each => reaches(graph, component, each) && keys.every(key => each.components.has(key)) && indexes.every(index => each.indexes.has(index)))
                    .sort((a, b) => a.components.size - b.components.size)[0];
                if (owner === undefined || isWithin(component, owner.component)) continue;
                const name = declarator.id.name;
                violate(file, 'archetype-owns', `${kind} \`${name}\` uses only what \`${owner.name}\` owns: its components${indexes.length > 0 ? ' and indexes' : ''}.`,
                    `Move it to \`${owner.name}\`: a member of ${owner.component}/, one declaration a file, named for what it does without the type's name, and reached as ${owner.name}.<member>.`);
            }
        }
    }
};

/**
 * Whether `owner`'s TypeSpace holds what `component` declares: in the same layer, or, where the layer passes it on, in a
 * layer of the same name of any feature.
 */
const reaches = (graph: Graph, component: string, owner: Owner): boolean => {
    const layer = graph.topOf(owner.component);
    if (graph.topOf(component) === layer) return true;
    if (graph.layerOf(component) !== graph.layerOf(owner.component)) return false;
    return graph.importsOf(`${layer}/index.ts`).some(({ spec }) => graph.resolve(`${layer}/index.ts`, spec) === graph.typeSpaceOf(owner.component)?.file);
};

/** Every archetype's TypeSpace. */
const ownersOf = (graph: Graph): Owner[] => graph.components.flatMap(component => {
    const typeSpace = graph.typeSpaceOf(component);
    if (typeSpace === undefined) return [];
    const files = graph.rootFiles(component);
    const archetype = files.flatMap(file => archetypesOf(graph, file))[0];
    if (archetype === undefined) return [];
    const indexes = new Set(files.flatMap(file => exportedVariables(graph.moduleOf(file)).flatMap(variable => variable.declarations
        .flatMap(declarator => declarator.id.type === 'Identifier' && ownedKind(graph.moduleOf(file), declarator.init) === 'index' ? [`${file}#${declarator.id.name}`] : []))));
    return [{ name: typeSpace.name, component, components: new Set(archetype.members), indexes }];
});

/** Every resource's key, by `file#name`. */
const resourceKeys = (graph: Graph): Set<string> => new Set(graph.tsPaths.filter(path => !isTest(path))
    .flatMap(file => declarationsOf(graph.moduleOf(file), file, true).filter(each => each.kind === 'resource').map(each => `${file}#${each.name}`)));

/** The indexes, by `file#name`, a declaration names, followed through imports, members of a TypeSpace or namespace included. */
const indexesIn = (graph: Graph, file: string, module: Module, node: Node): string[] => {
    const found = new Set<string>();
    const add = (origin: Origin | undefined): void => {
        if (origin === undefined) return;
        const declarator = declaratorIn(graph.moduleOf(origin.file), origin.name);
        if (ownedKind(graph.moduleOf(origin.file), declarator?.init) === 'index') found.add(`${origin.file}#${origin.name}`);
    };
    walk(module, each => {
        if (each.type === 'MemberExpression' && !each.computed && each.object.type === 'Identifier' && each.property.type === 'Identifier') {
            if (!isLocal(module, each, each.object.name)) add(memberOrigin(graph, file, each.object.name, each.property.name));
        } else if (each.type === 'Identifier' && !isProperty(module, each) && !isLocal(module, each, each.name)) add(bindingOrigin(graph, file, each.name));
    }, node);
    return [...found];
};

/** Whether an identifier is a property's name, `b` of `a.b` or of `{ b: c }`, rather than a reference. */
const isProperty = (module: Module, node: Node): boolean => {
    const parent = module.parents.get(node);
    return (parent?.type === 'MemberExpression' && !parent.computed && parent.property === node)
        || (parent?.type === 'Property' && !parent.computed && parent.key === node && !parent.shorthand);
};

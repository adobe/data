// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Declaration } from '../../map.js';
import { exportsOf, textOf, walk, type Module, type Node } from '../syntax.js';

const kinds = { Components: 'component', Resources: 'resource' } as const;

/** The text of the `type` member of a declaration's type literal, `{ type: string; default: "" }`. */
const typeIn = (module: Module, literal: Node): string | undefined => {
    if (literal.type !== 'TSTypeLiteral') return undefined;
    for (const member of literal.members) {
        if (member.type !== 'TSPropertySignature' || member.key.type !== 'Identifier' || member.key.name !== 'type') continue;
        return member.typeAnnotation === null ? undefined : textOf(module, member.typeAnnotation.typeAnnotation);
    }
    return undefined;
};

/** The components and resources a file declares by augmenting `@adobe/ecs`'s `Components` and `Resources`, keyed by a symbol it exports. */
export const declarationsOf = (module: Module, file: string): Declaration[] => {
    const found: Declaration[] = [];
    const exported = new Set(exportsOf(module));
    walk(module, node => {
        if (node.type !== 'TSInterfaceDeclaration' || (node.id.name !== 'Components' && node.id.name !== 'Resources')) return;
        const kind = kinds[node.id.name];
        for (const member of node.body.body) {
            if (member.type !== 'TSPropertySignature' || member.typeAnnotation === null) continue;
            const name = member.key.type === 'Identifier' ? member.key.name : member.key.type === 'Literal' ? String(member.key.value) : undefined;
            const type = typeIn(module, member.typeAnnotation.typeAnnotation);
            if (name !== undefined && exported.has(name) && type !== undefined) found.push({ kind, name, type, file });
        }
    });
    return found;
};

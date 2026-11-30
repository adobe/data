// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Declaration } from './folders.js';
import { docOf, exportsOf, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { declaratorIn } from './systems.js';

const kinds = { Components: 'component', Resources: 'resource' } as const;

/** The text of member `name` of a declaration's type literal, `type` of `{ type: string; default: "" }`. */
const memberIn = (module: Module, literal: Node, name: string): string | undefined => {
    if (literal.type !== 'TSTypeLiteral') return undefined;
    for (const member of literal.members) {
        if (member.type !== 'TSPropertySignature' || member.key.type !== 'Identifier' || member.key.name !== name) continue;
        return member.typeAnnotation === null ? undefined : textOf(module, member.typeAnnotation.typeAnnotation);
    }
    return undefined;
};

/** What a declaration's `public` trait, as written, lets other modules do: `true` when it's left out. */
const publicOf = (text: string | undefined): Declaration['public'] => {
    switch (text?.replace(/'/g, '"')) {
        case 'false': return false;
        case '"read"': return 'read';
        case '"write"': return 'write';
        default: return true;
    }
};

/**
 * The components and resources a file declares by augmenting `@adobe/ecs`'s `Components` and `Resources`: those keyed
 * by a symbol it exports, or every one with `all`.
 */
export const declarationsOf = (module: Module, file: string, all = false): Declaration[] => {
    const found: Declaration[] = [];
    const exported = new Set(exportsOf(module));
    walk(module, node => {
        if (node.type !== 'TSInterfaceDeclaration' || (node.id.name !== 'Components' && node.id.name !== 'Resources')) return;
        const kind = kinds[node.id.name];
        for (const member of node.body.body) {
            if (member.type !== 'TSPropertySignature' || member.typeAnnotation === null) continue;
            const name = member.key.type === 'Identifier' ? member.key.name : member.key.type === 'Literal' ? String(member.key.value) : undefined;
            const literal = member.typeAnnotation.typeAnnotation;
            const type = memberIn(module, literal, 'type');
            if (name !== undefined && (all || exported.has(name)) && type !== undefined) {
                const key = declaratorIn(module, name);
                const doc = key === undefined ? '' : docOf(module, statementOf(module, key));
                found.push({ kind, name, type, public: publicOf(memberIn(module, literal, 'public')), exported: exported.has(name), doc, record: textOf(module, member), file, line: lineOf(module, member) });
            }
        }
    });
    return found;
};

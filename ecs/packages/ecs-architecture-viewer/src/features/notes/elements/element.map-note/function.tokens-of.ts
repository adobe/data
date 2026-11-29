// © 2026 Adobe. MIT License. See /LICENSE for details.

const keywords: ReadonlySet<string> = new Set(("abstract as async await break case catch class const continue declare default delete do else enum export extends false "
    + "finally for from function get if implements import in instanceof interface keyof let module new null of private protected public readonly "
    + "return satisfies set static super switch this throw true try type typeof undefined unique var void while yield").split(" "));

const token = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?n?\b|\b0x[\da-f_]+\b)|([A-Za-z_$][\w$]*)(\s*:(?!:))?/gi;

/**
 * Code as TypeScript, cut into tokens, each of its kind: a comment, string, number, keyword, a key (a name followed
 * by a colon), a type (a capitalized name) or a name; `null` for the text between them. Joined, they give the code.
 */
export const tokensOf = (code: string): readonly { readonly kind: TokenKind | null; readonly text: string }[] => {
    const tokens: { readonly kind: TokenKind | null; readonly text: string }[] = [];
    const text = (value: string | undefined): void => {
        if (value !== undefined && value !== "") tokens.push({ kind: null, text: value });
    };
    let at = 0;
    for (const found of code.matchAll(token)) {
        text(code.slice(at, found.index));
        const [whole, comment, string, number, word, colon] = found;
        if (comment !== undefined) tokens.push({ kind: "comment", text: comment });
        else if (string !== undefined) tokens.push({ kind: "string", text: string });
        else if (number !== undefined) tokens.push({ kind: "number", text: number });
        else if (word !== undefined && keywords.has(word)) {
            tokens.push({ kind: "keyword", text: word });
            text(colon);
        }
        else if (word !== undefined && colon !== undefined) {
            tokens.push({ kind: "key", text: word });
            text(colon);
        }
        else if (word !== undefined) tokens.push({ kind: /^[A-Z]/.test(word) ? "type" : "name", text: word });
        at = found.index + whole.length;
    }
    text(code.slice(at));
    return tokens;
};

type TokenKind = "comment" | "string" | "number" | "keyword" | "key" | "type" | "name";

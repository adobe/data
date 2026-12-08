// © 2026 Adobe. MIT License. See /LICENSE for details.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadParser } from '#parser';
import type { CompiledForm, CompiledOf, CompiledSystem } from '../../map.js';
import { dirname as posixDirname, join as posixJoin } from '../path.js';
import { chainOf, nameOf, parseModule, walk, type Module, type Node, type Parse } from '../syntax.js';
import { hasCompilerModule, isFunction, loadCompilerModule } from './build-internals.js';

type Language = 'js' | 'ts' | 'tsx';

/** What one backend gives a system, as the build's `describeSystems` says. */
type Backend =
    | { readonly kind: 'compiled'; readonly code: string }
    | { readonly kind: 'eligible'; readonly code: string; readonly reason: string }
    | { readonly kind: 'registration' | 'none'; readonly reason: string };

/** A system of a module as the build's memory compiler describes it, by the fields read here. */
type Described = { readonly binding: string | null; readonly runs: string; readonly js: Backend; readonly wasm: Backend; readonly wgsl: Backend };

type Compiled = { readonly systems?: readonly Described[] } | { readonly failure: string };

type MemoryCompiler = {
    readonly compile: (file: string, code: string, kernelUrl: (index: number) => string, options: { readonly describe: boolean }) => Promise<Compiled>;
};

type CreateMemoryCompiler = (host: {
    readonly files: ReadonlyMap<string, string>;
    readonly parse: (code: string, options: { readonly lang: Language }, file?: string) => unknown;
    readonly strip: (code: string, file: string, lang: 'ts' | 'tsx') => { readonly code: string; readonly mappings: string } | { readonly error: string };
    readonly packageRoot: string;
}) => MemoryCompiler;

/** The parser and transformer the app's Vite bundles with, by the fields read here. */
type ParseSync = (file: string, code: string, options: { readonly lang: Language; readonly preserveParens: boolean }) => { readonly program: unknown; readonly errors: readonly { readonly message: string }[] };
type TransformSync = (file: string, code: string, options: { readonly lang: Language; readonly sourcemap: boolean }) => {
    readonly code: string; readonly map?: { readonly mappings: string } | null; readonly errors: readonly { readonly message: string }[];
};

/** The `@adobe/ecs` the app imports: the first `node_modules/@adobe/ecs` above its source folder, by that path. */
const appEcsFolder = (sourceFolder: string): string | undefined => {
    for (let dir = sourceFolder; ; dir = dirname(dir)) {
        const folder = join(dir, 'node_modules', '@adobe', 'ecs');
        if (existsSync(join(folder, 'package.json'))) return folder;
        if (dirname(dir) === dir) return undefined;
    }
};

/**
 * Files by absolute path as the memory compiler reads them: the source folder's from `files`, any other from disk,
 * read as asked for.
 */
class SourceFiles extends Map<string, string> {
    constructor(private readonly sourceFolder: string, private readonly files: Readonly<Record<string, string>>) {
        super();
    }

    override get(path: string): string | undefined {
        if (path.startsWith(`${this.sourceFolder}${sep}`)) {
            const given = this.files[path.slice(this.sourceFolder.length + 1).split(sep).join('/')];
            if (given !== undefined) return given;
        }
        try {
            return statSync(path).isFile() ? readFileSync(path, 'utf8') : undefined;
        } catch {
            // No file there.
            return undefined;
        }
    }

    override has(path: string): boolean {
        return this.get(path) !== undefined;
    }
}

/** The file of the source folder a relative import of `file` names, `.js` read as the `.ts` beside it. */
const importedFile = (files: Readonly<Record<string, string>>, file: string, specifier: string): string | undefined => {
    const path = posixJoin(posixDirname(file), specifier);
    return [path, path.replace(/\.js$/, '.ts'), `${path}.ts`, `${path}/index.ts`].find(candidate => files[candidate] !== undefined);
};

/** A key's member of `Components` or `Resources` in a module's `declare module`. */
type DeclaredKey = { readonly interface: 'Components' | 'Resources'; readonly optional: boolean; readonly annotation: Node; readonly end: number };

/** The declaration of the key `name` a module declares. */
const declaredKey = (module: Module, name: string): DeclaredKey | undefined => {
    let found: DeclaredKey | undefined;
    walk(module, node => {
        if (found !== undefined || node.type !== 'TSInterfaceDeclaration' || (node.id.name !== 'Components' && node.id.name !== 'Resources')) return;
        for (const member of node.body.body) {
            if (member.type !== 'TSPropertySignature' || !member.computed || member.key.type !== 'Identifier' || member.key.name !== name || member.typeAnnotation === null) continue;
            found = { interface: node.id.name, optional: member.optional, annotation: member.typeAnnotation, end: member.end };
        }
    });
    return found;
};

/**
 * A module's text with the components and resources it imports from the source folder's files declared in it in their
 * place, so the build lays out what its kernels read as the world does when it registers them: each key whose type
 * names only types imported from packages, those imported beside it.
 */
const withImportedDeclarations = (parse: Parse, files: Readonly<Record<string, string>>, file: string, text: string): string => {
    const module = parseModule(parse, file, text);
    /** The module each name the system's module imports comes from. */
    const bound = new Map<string, string>();
    for (const statement of module.program.body) {
        if (statement.type !== 'ImportDeclaration') continue;
        for (const specifier of statement.specifiers) bound.set(specifier.local.name, statement.source.value);
    }
    const members: Record<'Components' | 'Resources', string[]> = { Components: [], Resources: [] };
    const typeImports: string[] = [];
    const modules = new Map<string, Module>();
    const moduleAt = (path: string): Module | undefined => {
        const found = modules.get(path), source = files[path];
        if (found !== undefined || source === undefined) return found;
        const parsed = parseModule(parse, path, source);
        modules.set(path, parsed);
        return parsed;
    };
    /** The package each name a module imports comes from. */
    const packagedIn = (declaring: Module): ReadonlyMap<string, string> => new Map(declaring.program.body.flatMap(each =>
        each.type !== 'ImportDeclaration' || each.source.value.startsWith('.') ? [] : each.specifiers.map((specifier): [string, string] => [specifier.local.name, each.source.value])));
    /**
     * The module declaring the key `name` that `specifier` in `from` names, followed through re-exports, and its
     * declaration there.
     */
    const originOf = (specifier: string, name: string, from = file, depth = 0): { readonly module: Module; readonly member: DeclaredKey } | undefined => {
        const path = importedFile(files, from, specifier);
        const target = path === undefined || depth > 8 ? undefined : moduleAt(path);
        if (path === undefined || target === undefined) return undefined;
        const member = target.text.includes('declare module') ? declaredKey(target, name) : undefined;
        if (member !== undefined) return { module: target, member };
        for (const statement of target.program.body) {
            if (statement.type === 'ExportAllDeclaration' && statement.exported === null) {
                const found = originOf(statement.source.value, name, path, depth + 1);
                if (found !== undefined) return found;
            }
            if (statement.type !== 'ExportNamedDeclaration' || statement.source === null) continue;
            for (const each of statement.specifiers) {
                if (nameOf(each.exported) === name) return originOf(statement.source.value, nameOf(each.local), path, depth + 1);
            }
        }
        return undefined;
    };
    /**
     * Declares the key `local` names, as `origin` declares it, in the module: when its type names only types imported from
     * packages, those imported beside it. Whether it did.
     */
    const declare = (local: string, origin: { readonly module: Module; readonly member: DeclaredKey }): boolean => {
        const { module: declaring, member } = origin;
        const types = new Set<string>();
        walk(declaring, each => { if (each.type === 'TSTypeReference' && each.typeName.type === 'Identifier') types.add(each.typeName.name); }, member.annotation);
        const packaged = packagedIn(declaring);
        if ([...types].some(type => packaged.get(type) === undefined || (bound.has(type) && bound.get(type) !== packaged.get(type)))) return false;
        for (const type of types) {
            if (bound.has(type)) continue;
            const from = packaged.get(type) ?? '';
            bound.set(type, from);
            typeImports.push(`import type { ${type} } from ${JSON.stringify(from)};`);
        }
        members[member.interface].push(`        [${local}]${member.optional ? '?' : ''}${declaring.text.slice(member.annotation.start, member.end)}`);
        return true;
    };
    /** The file of the namespace an export `name` of the module at `path` is: `export * as name from`, through re-exports. */
    const namespaceAt = (path: string, name: string, depth = 0): string | undefined => {
        const target = depth > 8 ? undefined : moduleAt(path);
        if (target === undefined) return undefined;
        for (const statement of target.program.body) {
            if (statement.type === 'ExportAllDeclaration') {
                const next = importedFile(files, path, statement.source.value);
                if (next === undefined) continue;
                if (statement.exported !== null && nameOf(statement.exported) === name) return next;
                const found = statement.exported === null ? namespaceAt(next, name, depth + 1) : undefined;
                if (found !== undefined) return found;
            } else if (statement.type === 'ExportNamedDeclaration' && statement.source !== null) {
                const each = statement.specifiers.find(specifier => nameOf(specifier.exported) === name);
                const next = each === undefined ? undefined : importedFile(files, path, statement.source.value);
                if (each !== undefined && next !== undefined) return namespaceAt(next, nameOf(each.local), depth + 1);
            }
        }
        return undefined;
    };
    /** Each range whose keys are declared in place, an import statement or a key named through a namespace, with the text left of it. */
    const replaced: { readonly start: number; readonly end: number; readonly text: string }[] = [];
    // A key named through a namespace, `Todo.done` or `Model.Todo.done`, is declared in place under a name of its own.
    const named = new Set<string>();
    const chains: { readonly start: number; readonly end: number; readonly names: readonly string[] }[] = [];
    walk(module, each => {
        if (each.type !== 'MemberExpression' || chains.some(chain => chain.start <= each.start && each.end <= chain.end)) return;
        const names = chainOf(each);
        if (names !== null && names.length > 1) chains.push({ start: each.start, end: each.end, names });
    });
    for (const { start, end, names } of chains) {
        const [first = '', ...path] = names;
        const last = path.pop() ?? '';
        const statement = module.program.body.find(each => each.type === 'ImportDeclaration' && each.specifiers.some(specifier => specifier.local.name === first));
        if (statement?.type !== 'ImportDeclaration' || !statement.source.value.startsWith('.')) continue;
        const specifier = statement.specifiers.find(each => each.local.name === first);
        const imported = importedFile(files, file, statement.source.value);
        let at = imported === undefined ? undefined : specifier?.type === 'ImportNamespaceSpecifier' ? imported
            : specifier?.type === 'ImportSpecifier' ? namespaceAt(imported, nameOf(specifier.imported)) : undefined;
        for (const member of path) at = at === undefined ? undefined : namespaceAt(at, member);
        const origin = at === undefined ? undefined : originOf(`./${at.slice(posixDirname(at).length + 1)}`, last, at);
        if (origin === undefined) continue;
        const local = `${names.join('$')}$key`;
        if (!named.has(local) && !declare(local, origin)) continue;
        if (!named.has(local)) replaced.push({ start: module.text.length, end: module.text.length, text: `\nconst ${local} = Symbol();` });
        named.add(local);
        replaced.push({ start, end, text: local });
    }
    for (const statement of module.program.body) {
        if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type' || !statement.source.value.startsWith('.')
            || statement.specifiers.some(specifier => specifier.type !== 'ImportSpecifier')) continue;
        const moved = new Set<string>();
        for (const specifier of statement.specifiers) {
            if (specifier.type !== 'ImportSpecifier') continue;
            const origin = originOf(statement.source.value, nameOf(specifier.imported));
            if (origin === undefined || !declare(specifier.local.name, origin)) continue;
            moved.add(specifier.local.name);
        }
        if (moved.size === 0) continue;
        const kept = statement.specifiers.filter(specifier => !moved.has(specifier.local.name)).map(specifier => text.slice(specifier.start, specifier.end));
        const keys = [...moved].map(name => `${name} = Symbol()`).join(', ');
        replaced.push({
            start: statement.start, end: statement.end,
            text: `${kept.length === 0 ? '' : `import { ${kept.join(', ')} } from ${JSON.stringify(statement.source.value)}; `}const ${keys};`,
        });
    }
    if (replaced.length === 0) return text;
    let declared = text;
    for (const { start, end, text: replacement } of [...replaced].sort((a, b) => b.start - a.start)) declared = `${declared.slice(0, start)}${replacement}${declared.slice(end)}`;
    const interfaces = (['Components', 'Resources'] as const).flatMap(name => members[name].length === 0 ? [] : [`    interface ${name} {\n${members[name].join('\n')}\n    }`]);
    return `${declared}\n${typeImports.join('\n')}\ndeclare module '@adobe/ecs' {\n${interfaces.join('\n')}\n}\n`;
};

/** A described backend's form in the document; none for a backend that gives the system none. */
const formOf = (backend: Backend): CompiledForm | undefined =>
    backend.kind === 'compiled' ? { state: 'compiled', code: backend.code }
        : backend.kind === 'eligible' ? { state: 'eligible', code: backend.code, reason: backend.reason }
            : backend.kind === 'registration' ? { state: 'registration', reason: backend.reason } : undefined;

/** A described system in the document, or undefined where no backend gives it a form. */
const compiledSystemOf = (system: Described): CompiledSystem | undefined => {
    const js = formOf(system.js), wasm = formOf(system.wasm), wgsl = formOf(system.wgsl);
    if (js === undefined && wasm === undefined && wgsl === undefined) return undefined;
    return { runsOn: system.runs, ...(js === undefined ? {} : { js }), ...(wasm === undefined ? {} : { wasm }), ...(wgsl === undefined ? {} : { wgsl }) };
};

/**
 * What the build compiles each system of the source folder at `sourceFolder` to, its files' text from `files` (by
 * their posix paths there), as `@adobe/ecs`'s memory compiler describes it, with the declarations of the components
 * and resources each file imports beside it (`withImportedDeclarations`); undefined where the app's `@adobe/ecs` has
 * no such compiler or there's no Vite to parse with. A file that fails to compile has no systems compiled.
 */
export const loadCompiledOf = async (sourceFolder: string, files: Readonly<Record<string, string>>): Promise<CompiledOf | undefined> => {
    const packageRoot = appEcsFolder(sourceFolder);
    if (packageRoot === undefined || !hasCompilerModule(packageRoot, 'memory-compiler')) return undefined;
    let parseSync: unknown, transformSync: unknown, createMemoryCompiler: unknown;
    try {
        const vite = fileURLToPath(import.meta.resolve('vite'));
        const utils: Record<string, unknown> = await import(pathToFileURL(createRequire(vite).resolve('rolldown/utils')).href);
        ({ parseSync, transformSync } = utils);
        ({ createMemoryCompiler } = await loadCompilerModule(packageRoot, 'memory-compiler'));
    } catch {
        // No Vite, or none bundling with rolldown, to parse with.
        return undefined;
    }
    if (!isFunction<ParseSync>(parseSync) || !isFunction<TransformSync>(transformSync) || !isFunction<CreateMemoryCompiler>(createMemoryCompiler)) return undefined;
    const parse = await loadParser();
    const compiler = createMemoryCompiler({
        files: new SourceFiles(sourceFolder, files),
        packageRoot,
        parse: (code, { lang }, file) => {
            const { program, errors } = parseSync(file ?? 'file.js', code, { lang, preserveParens: false });
            if (errors.length > 0) throw new Error(errors.map(error => error.message).join('\n'));
            return program;
        },
        strip: (code, file, lang) => {
            const { code: stripped, map, errors } = transformSync(file, code, { lang, sourcemap: true });
            return errors.length > 0 ? { error: errors.map(error => error.message).join('\n') } : { code: stripped, mappings: map?.mappings ?? '' };
        },
    });
    /** What each file's text compiled to, by its path and its text's hash. */
    const cache = new Map<string, ReadonlyMap<string, CompiledSystem>>();
    return async file => {
        const text = files[file];
        if (text === undefined) return new Map();
        const key = `${file}\n${createHash('sha1').update(text).digest('hex')}`;
        const cached = cache.get(key);
        if (cached !== undefined) return cached;
        const systems = new Map<string, CompiledSystem>();
        try {
            const compiled = await compiler.compile(join(sourceFolder, file), withImportedDeclarations(parse, files, file, text), index => JSON.stringify(`kernel:${index}`), { describe: true });
            for (const system of 'systems' in compiled ? compiled.systems ?? [] : []) {
                const found = system.binding === null || systems.has(system.binding) ? undefined : compiledSystemOf(system);
                if (system.binding !== null && found !== undefined) systems.set(system.binding, found);
            }
        } catch {
            // A module the build can't describe shows no compiled forms.
        }
        cache.set(key, systems);
        return systems;
    };
};

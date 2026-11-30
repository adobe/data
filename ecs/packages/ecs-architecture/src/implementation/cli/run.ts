// © 2026 Adobe. MIT License. See /LICENSE for details.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../../check.js';
import { architectureOf } from '../../map.js';
import { loadBuildAccess } from '../map/build-access.js';
import type { Config } from '../../config.js';
import type { Violation } from '../../violation.js';
import { agentFiles, claudeRules, copilotInstructions, parseRule, type RuleSource } from '../agents.js';
import { configOf } from './config-of.js';

/** What a command printed and the code it exits with. */
export type Outcome = { readonly output: string; readonly code: number };

const usage = `Usage: ecs-architecture <command> [options], in the app's package folder

  check [--format text|github|json]   report what breaks the standard, 1 if anything does
  map [--out <folder>]                write the app's architecture map, to open from disk, as dist/architecture/index.html,
                                      with the viewer @adobe/ecs-architecture-viewer installed beside it
  map --json [<file>]                 write its architecture document, dist/architecture.json
  agents [--check]                    write the agent rules at the repository's root, or say which are out of date
`;

/** Runs a command, as `ecs-architecture` with `args`, for the package in `folder`. */
export const run = async (args: readonly string[], folder: string): Promise<Outcome> => {
    const [command, ...options] = args;
    const read = readConfig(folder);
    if (typeof read === 'string') return { output: `${read}\n`, code: 2 };
    const source = join(folder, read.source ?? 'src');
    if ((command === 'check' || command === 'map') && !existsSync(source)) return { output: `No source folder ${source}: set "ecsArchitecture.source" in package.json.\n`, code: 2 };
    switch (command) {
        case 'check': return runCheck(options, source, read);
        case 'map': return runMap(options, folder, source, read);
        case 'agents': return runAgents(options.includes('--check'), read.agents === undefined ? repositoryOf(folder) : join(folder, read.agents));
        default: return { output: usage, code: command === undefined || command === '--help' ? 0 : 2 };
    }
};

/** The package's configuration, its package.json's `ecsArchitecture`, or what's wrong with it. */
const readConfig = (folder: string): Config | string => {
    const path = join(folder, 'package.json');
    if (!existsSync(path)) return `No package.json in ${folder}: run ecs-architecture in the app's package folder.`;
    const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const value = typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'ecsArchitecture') : undefined;
    return value === undefined ? {} : configOf(value);
};

/** Every `.ts` and `.md` file under `folder`, by its posix path there, but those in `node_modules` and dot folders. */
const filesOf = (folder: string): Record<string, string> => {
    const files: Record<string, string> = {};
    const visit = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const path = join(dir, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile() && /\.(ts|md)$/.test(entry.name)) files[relative(folder, path).split(sep).join('/')] = readFileSync(path, 'utf8');
        }
    };
    if (existsSync(folder)) visit(folder);
    return files;
};

/** The repository's root: the nearest folder holding `.git`, or `folder` itself outside one. */
const repositoryOf = (folder: string): string => {
    for (let dir = folder; ; dir = dirname(dir)) {
        if (existsSync(join(dir, '.git'))) return dir;
        if (dirname(dir) === dir) return folder;
    }
};

/** A property value of a workflow command, escaped as GitHub reads it. */
const escapeProperty = (text: string): string => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
const escapeData = (text: string): string => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

const runCheck = async (options: readonly string[], source: string, config: Config): Promise<Outcome> => {
    const at = options.indexOf('--format');
    const format = at < 0 ? 'text' : options[at + 1];
    if (format !== 'text' && format !== 'github' && format !== 'json') return { output: `Unknown format ${format}: text, github or json.\n`, code: 2 };
    const files = filesOf(source);
    const violations = await check(files, config, await loadBuildAccess());
    const code = violations.length === 0 ? 0 : 1;
    if (format === 'json') return { output: `${JSON.stringify(violations, null, 2)}\n`, code };
    if (format === 'github') {
        const root = repositoryOf(source);
        const pathOf = (violation: Violation): string => relative(root, join(source, violation.file)).split(sep).join('/');
        return { output: violations.map(violation => `::error file=${escapeProperty(pathOf(violation))},title=${escapeProperty(violation.rule)}::${escapeData(`${violation.problem} Fix: ${violation.fix}`)}\n`).join(''), code };
    }
    if (violations.length === 0) return { output: `architecture ok: ${Object.keys(files).length} files, no violations\n`, code };
    const listed = violations.map(violation => `${violation.file}\n  [${violation.rule}] ${violation.problem}\n  fix: ${violation.fix}\n`).join('\n');
    return { output: `${listed}\n${violations.length} violation(s). The standard is node_modules/@adobe/ecs-architecture/standard.md.\n`, code };
};

const runMap = async (options: readonly string[], folder: string, source: string, config: Config): Promise<Outcome> => {
    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const name = typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'name') : undefined;
    const title = typeof name === 'string' ? name : basename(folder);
    const jsonAt = options.indexOf('--json');
    const viewer = jsonAt < 0 ? viewerFolder(folder, name) : undefined;
    if (jsonAt < 0 && viewer === undefined) {
        return { output: 'Can\'t find the built viewer: install @adobe/ecs-architecture-viewer as a devDependency beside @adobe/ecs-architecture. map --json writes the document alone.\n', code: 2 };
    }
    const document = { ...await architectureOf(filesOf(source), title, config, await loadBuildAccess()), source };
    if (viewer === undefined) {
        const next = options[jsonAt + 1];
        const json = resolve(folder, next === undefined || next.startsWith('--') ? join('dist', 'architecture.json') : next);
        mkdirSync(dirname(json), { recursive: true });
        writeFileSync(json, `${JSON.stringify(document, null, 2)}\n`);
        return { output: `wrote ${relative(folder, json)}\n`, code: 0 };
    }
    const at = options.indexOf('--out');
    const named = at < 0 ? join('dist', 'architecture') : options[at + 1];
    if (named === undefined || named.startsWith('--')) return { output: '--out needs the folder to write the map in.\n', code: 2 };
    const out = resolve(folder, named);
    mkdirSync(out, { recursive: true });
    for (const entry of readdirSync(viewer, { withFileTypes: true })) if (entry.isFile()) copyFileSync(join(viewer, entry.name), join(out, entry.name));
    writeFileSync(join(out, 'map.js'), `globalThis.architectureMap = ${JSON.stringify(document)};\n`);
    return { output: `wrote ${relative(folder, join(out, 'index.html'))}\n`, code: 0 };
};

/** The name of the viewer package, whose built `dist` the map is drawn by. */
const viewerPackage = '@adobe/ecs-architecture-viewer';

/**
 * The built `dist` of the `@adobe/ecs-architecture-viewer` an app named `name` at `folder` installs, or the viewer's
 * own, if it's installed and built.
 */
const viewerFolder = (folder: string, name: unknown): string | undefined => {
    if (name === viewerPackage) return existsSync(join(folder, 'dist', 'index.html')) ? join(folder, 'dist') : undefined;
    for (let dir = folder; ; dir = dirname(dir)) {
        const dist = join(dir, 'node_modules', ...viewerPackage.split('/'), 'dist');
        if (existsSync(join(dist, 'index.html'))) return dist;
        if (dirname(dir) === dir) return undefined;
    }
};

/** The rule sources in a package's `rules` folder. */
const rulesIn = (folder: string): RuleSource[] => {
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter(name => name.endsWith('.md')).sort()
        .map(name => parseRule(readFileSync(join(folder, name), 'utf8'))).filter(rule => rule !== undefined);
};

/** The folder of the installed `@adobe/ecs`, from the module its root export resolves to. */
const ecsFolder = (): string | undefined => {
    let resolved: string;
    try {
        resolved = fileURLToPath(import.meta.resolve('@adobe/ecs'));
    } catch {
        return undefined;
    }
    for (let dir = dirname(resolved); dirname(dir) !== dir; dir = dirname(dir)) {
        const manifest = join(dir, 'package.json');
        if (existsSync(manifest) && /"name":\s*"@adobe\/ecs"/.test(readFileSync(manifest, 'utf8'))) return dir;
    }
    return undefined;
};

/** Every file under `folder` of the repository at `root`, by its posix path from the root. */
const filesUnder = (root: string, folder: string): Record<string, string> => {
    const files: Record<string, string> = {};
    const visit = (dir: string): void => {
        if (!existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile()) files[relative(root, path).split(sep).join('/')] = readFileSync(path, 'utf8');
        }
    };
    visit(join(root, folder));
    return files;
};

const runAgents = (checking: boolean, root: string): Outcome => {
    const ownRules = fileURLToPath(new URL('../../../rules/', import.meta.url));
    const ecs = ecsFolder();
    if (ecs === undefined) return { output: 'Can\'t find @adobe/ecs: install it beside @adobe/ecs-architecture.\n', code: 2 };
    const existing: Record<string, string> = { ...filesUnder(root, claudeRules), ...filesUnder(root, copilotInstructions) };
    for (const name of ['AGENTS.md', 'CLAUDE.md']) if (existsSync(join(root, name))) existing[name] = readFileSync(join(root, name), 'utf8');
    const summary = readFileSync(join(ownRules, 'AGENTS.md'), 'utf8');
    const { write, remove } = agentFiles(summary, [...rulesIn(ownRules), ...rulesIn(join(ecs, 'rules'))], existing);
    const paths = Object.keys(write).sort();
    if (checking) {
        const stale = [...paths, ...remove].sort().map(path => `out of date: ${path} (run ecs-architecture agents)`);
        return { output: `${stale.length === 0 ? 'agent rules ok' : stale.join('\n')}\n`, code: stale.length === 0 ? 0 : 1 };
    }
    const lines: string[] = [];
    for (const path of paths) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), write[path] ?? '');
        lines.push(`wrote ${path}`);
    }
    for (const path of remove) {
        rmSync(join(root, path));
        lines.push(`removed ${path}`);
    }
    return { output: `${lines.length === 0 ? 'agent rules ok' : lines.join('\n')}\n`, code: 0 };
};

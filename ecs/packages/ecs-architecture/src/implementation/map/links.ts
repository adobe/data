// © 2026 Adobe. MIT License. See /LICENSE for details.
import { execFileSync } from 'node:child_process';
import { relative, sep } from 'node:path';

/** A package.json's `repository`: a url or shorthand, or one with the package's folder in the repository. */
export type Repository = string | { readonly url?: string; readonly directory?: string };

/** The template linking to a file's line in VS Code, for a source folder at the absolute path `source`. */
export const editorLink = (source: string): string => {
    const path = source.split('\\').join('/');
    return `vscode://file${encodeURI(`${path.startsWith('/') ? '' : '/'}${path}`)}/{file}:{line}`;
};

/** The `https://github.com/<owner>/<repository>` a package.json's repository url or shorthand names, if it's on GitHub. */
export const gitHubOf = (url: string): string | undefined => {
    const shorthand = /^(?:github:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url);
    const full = /^(?:git\+)?(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url)
        ?? /^git@github\.com:([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url);
    const found = full ?? shorthand;
    return found === null ? undefined : `https://github.com/${found[1]}/${found[2]}`;
};

/**
 * The template linking to a file's line on GitHub, at the commit `revision`, for a source folder at `path` in the
 * repository a package.json's `repository` names; undefined when that isn't on GitHub.
 */
export const webLink = (repository: Repository, revision: string, path: string): string | undefined => {
    const url = typeof repository === 'string' ? repository : repository.url;
    const home = url === undefined ? undefined : gitHubOf(url);
    const folder = path.split('\\').join('/').replace(/^\.?\/+|\/+$/g, '');
    return home === undefined ? undefined : `${home}/blob/${encodeURI(revision)}/${folder === '' ? '' : `${encodeURI(folder)}/`}{file}#L{line}`;
};

/** A git command's output in `folder`, trimmed, or undefined where it fails, outside a repository or without git. */
const git = (folder: string, ...args: string[]): string | undefined => {
    try {
        const output = execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        return output === '' ? undefined : output;
    } catch {
        return undefined;
    }
};

/**
 * The web link template for the source folder `source` of the package at `folder` whose `repository` is given: at the
 * commit checked out, or the branch, or `main` outside git; the source folder's path in the repository from the
 * repository's `directory`, else from git, else taking the package for the repository's root.
 */
export const webLinkOf = (repository: Repository | undefined, folder: string, source: string): string | undefined => {
    if (repository === undefined) return undefined;
    const revision = git(folder, 'rev-parse', 'HEAD') ?? git(folder, 'rev-parse', '--abbrev-ref', 'HEAD') ?? 'main';
    const directory = typeof repository === 'string' ? undefined : repository.directory;
    const inPackage = relative(folder, source).split(sep).join('/');
    const packagePath = directory ?? git(folder, 'rev-parse', '--show-prefix') ?? '';
    return webLink(repository, revision, [packagePath.replace(/\/+$/, ''), inPackage].filter(part => part !== '').join('/'));
};

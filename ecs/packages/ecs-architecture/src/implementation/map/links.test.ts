// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { editorLink, gitHubOf, webLink } from './links.js';

describe('links', () => {
    it('open a file\'s line in VS Code', () => {
        expect(editorLink('/work/my app/src')).toBe('vscode://file/work/my%20app/src/{file}:{line}');
        expect(editorLink('C:\\work\\src')).toBe('vscode://file/C:/work/src/{file}:{line}');
    });

    it('find GitHub in every form of a repository url', () => {
        for (const url of [
            'adobe/data', 'github:adobe/data', 'https://github.com/adobe/data', 'https://github.com/adobe/data.git',
            'git+https://github.com/adobe/data.git', 'git+ssh://git@github.com/adobe/data.git', 'git@github.com:adobe/data.git',
            'ssh://git@github.com/adobe/data', 'git://github.com/adobe/data.git',
        ]) expect(gitHubOf(url), url).toBe('https://github.com/adobe/data');
        expect(gitHubOf('https://gitlab.com/adobe/data.git')).toBeUndefined();
    });

    it('open a file\'s line on GitHub at a commit, in the source folder\'s directory', () => {
        expect(webLink({ url: 'git+https://github.com/adobe/data.git', directory: 'ecs' }, 'abc123', 'ecs/packages/todo/src'))
            .toBe('https://github.com/adobe/data/blob/abc123/ecs/packages/todo/src/{file}#L{line}');
        expect(webLink('adobe/data', 'main', '')).toBe('https://github.com/adobe/data/blob/main/{file}#L{line}');
        expect(webLink('adobe/data', 'feature/x', './src/')).toBe('https://github.com/adobe/data/blob/feature/x/src/{file}#L{line}');
        expect(webLink({ directory: 'app' }, 'main', 'src')).toBeUndefined();
        expect(webLink('https://example.com/data.git', 'main', 'src')).toBeUndefined();
    });
});

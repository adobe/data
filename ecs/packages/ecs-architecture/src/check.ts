// © 2026 Adobe. MIT License. See /LICENSE for details.
import { loadParser } from '#parser';
import type { Config } from './config.js';
import { createContext } from './implementation/check/context.js';
import { checkExports } from './implementation/check/exports.js';
import { checkImports } from './implementation/check/imports.js';
import { checkPublic } from './implementation/check/public.js';
import { checkConnect } from './implementation/check/connect.js';
import { checkArchetypeOwnership } from './implementation/check/archetypes.js';
import type { AccessOf } from './implementation/map/access.js';
import { checkComponents, checkFiles, checkFolders, checkPrivateFolders, checkRoot, checkTests, checkTypeSpaces } from './implementation/check/layout.js';
import { checkInternal, checkLength, checkLoadOrder, checkParts, checkPluginImports, checkPlugins, checkPluginSystems, checkQueriesInPlace, checkSideEffects, checkSystems, checkTestFiles } from './implementation/check/systems.js';
import { analyze, settingsOf } from './implementation/graph.js';
import type { Violation } from './violation.js';

/**
 * The violations of the standard in an application's source: `files` is every `.ts` and `.md` file of its source
 * folder, by its path in that folder, posix, to its text. `accessOf` gives what each system reads and writes, as the
 * build infers it, for checking the `public` trait.
 */
export const check = async (files: Readonly<Record<string, string>>, config?: Config, accessOf?: AccessOf): Promise<readonly Violation[]> => {
    const settings = settingsOf(config);
    const { context, violations } = createContext(analyze(files, settings, await loadParser()), settings);
    checkRoot(context);
    checkFolders(context);
    checkComponents(context);
    checkFiles(context);
    checkTypeSpaces(context);
    checkPrivateFolders(context);
    checkTests(context);
    const imports = checkImports(context);
    checkSystems(context);
    checkQueriesInPlace(context);
    checkPlugins(context);
    checkPluginImports(context);
    checkPluginSystems(context);
    checkLoadOrder(context);
    checkSideEffects(context);
    checkInternal(context);
    checkParts(context);
    checkLength(context);
    checkTestFiles(context);
    checkExports(context, imports);
    checkPublic(context, accessOf);
    checkConnect(context);
    checkArchetypeOwnership(context);
    return violations;
};

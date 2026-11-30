// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * The Vite plugin for an `@adobe/ecs` application: the build's compiler and the app's architecture map.
 * @module @adobe/ecs-architecture/vite
 */

export type Architecture = never;

/**
 * The build's plugins: `Architecture.plugin()` in an application's Vite config, in place of `Compiler.plugin()`, which
 * it includes, adding the architecture map, at `/architecture/` on the dev server and in `architecture/` beside the build.
 */
export * as Architecture from './implementation/vite/public.js';

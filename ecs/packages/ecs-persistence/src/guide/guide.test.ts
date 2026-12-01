// © 2026 Adobe. MIT License. See /LICENSE for details.
import { checkChapters } from "ecs-guide-checks";

/** What each chapter teaches, which its prose names as code and its program does. */
const teaches: { readonly [chapter: string]: readonly string[] } = {
    saving: ["[file]: \"position\"", "snapshot({ world, by: file })", "encode(", "decode(bytes, { by: file })", "spawn({ world", "entities", "failure"],
    copying: ["snapshot({ world, by: file, root", "dropped", "entities: false", "entities", "match: [byLabel]"],
    chunks: ["shared: true", "where: { [chunk]: [2, 0] }", "despawnWhere", "match: [byTree]"],
    settings: ["snapshot({ world, by: file })", "snapshot({ world, by: settings })", "decode", "spawn", "match: [byCamera]", "update: true"],
    watching: ["watch({ world, by: session }", "thread: \"page\"", "snapshot({ world, by: session })", "spawn"],
};

/**
 * Changes to each chapter's program, each taking away a point it teaches, which its output catches: each its code as
 * written, once in the program, what takes its place, and the failure it then prints, where it's one.
 */
const mutations: { readonly [chapter: string]: readonly (readonly [string, string, string?])[] } = {
    saving: [["; [file]: \"target\"", ""], ["; [file]: \"level\"", ""], ["; [file]: \"position\"", ""]],
    copying: [["root: ship", "root: hull"], ["[parent]: hull", "[parent]: ship"], [", match: [byLabel]", ""]],
    chunks: [["where: { [chunk]: [2, 0] }", "where: { [chunk]: [1, 0] }"], [", where: { [chunk]: [input.x, 0] }", ""], [", match: [byTree]", ""]],
    settings: [
        ["[panelOpen]: { type: boolean; default: false; [settings]: \"panel open\" }", "[panelOpen]: { type: boolean; default: false; [file]: \"panel open\" }"],
        ["const settingsAsDocument = decode(settingsBytes, { by: file });", "const settingsAsDocument = decode(settingsBytes, { by: settings });"],
        ["[tool]: { type: string; default: \"select\"; [settings]: \"tool\" }", "[tool]: { type: string; default: \"select\"; [settings]: \"tool\"; [file]: \"tool\" }"],
        [", update: true", ""],
    ],
    watching: [
        ["() => { due = true; }", "() => {}"],
        ["; [session]: \"filter\"", ""],
    ],
};

checkChapters({ folder: new URL(".", import.meta.url), teaches, mutations });

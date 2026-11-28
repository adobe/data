// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Resource } from '../resource/resource.js';
import { Component } from '../component/component.js';
import { System } from './system.js';
import { Query } from '../query/query-type.js';
import type { ThreadedBy } from './threads.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const node = Symbol("threadsTypeTest/node");
const label = Symbol("threadsTypeTest/label");
const audio = Symbol("threadsTypeTest/audio");
const position = Symbol("threadsTypeTest/position");
const document = Symbol("threadsTypeTest/document");
const settings = Symbol("threadsTypeTest/settings");
const time = Symbol("threadsTypeTest/time");
const tags = Symbol("threadsTypeTest/tags");

declare module '@adobe/ecs' {
    export interface Threads {
        threadsTypeTest: true;
    }
    export interface Components {
        [node]: { type: HTMLElement; thread: "main" };
        [label]: { type: string };
        [audio]: { type: AudioBuffer; thread: "threadsTypeTest" };
        [position]: { type: readonly [number, number] };
        [tags]: { type: readonly string[] };
    }
    export interface Resources {
        [document]: { type: Document | null; thread: "main" };
        [settings]: { type: { readonly name: string } | null };
        [time]: { type: number };
    }
}

// A system runs on the thread of the object components and resources it uses; strings and structs go with any. Its
// type places it by what it filters on, conditions and lookup keys; what its body uses places it at registration.
System.create({ components: { query: Query.create({ with: [position, node] }) } }, () => {});
System.create({ components: { query: Query.create({ with: [audio, position] }) } }, () => {});
System.create({ components: { query: Query.create({ with: [label] }) }, resources: { is: [settings] } }, () => {});
System.create({ components: { query: Query.create({ with: [label, node], not: [audio] }) } }, () => {});
System.create({ components: { query: Query.create({ with: [node] }) }, resources: { not: [settings] } }, () => {});
System.create({ components: { query: Query.create({ with: [node] }), changed: [label] }, lookup: { labels: { query: Query.create({ with: [label] }) } } }, () => {});
System.create({ components: { query: Query.create({ with: [tags, node] }) } }, () => {});

// @ts-expect-error change filters and conditions place it
System.create({ components: { changed: [tags, audio] } }, () => {});
// @ts-expect-error resources and components live on one thread
System.create({ components: { changed: [audio] }, resources: { is: [document] } }, () => {});

// Render systems run on gpuDevice's thread, "world".
System.render({ shader: { accessors: { place: position } } }, () => {});
// @ts-expect-error a render system's resources live with gpuDevice
System.render({ resources: { is: [document] }, shader: { accessors: { place: position } } }, () => {});

// A composite's members may live on different threads.
const render = System.create({ components: { query: Query.create({ with: [node] }) } }, () => {});
const play = System.create({ components: { query: Query.create({ with: [audio] }) } }, () => {});
export const frame = System.create({ systems: [render, play] });

// Sync systems too run on one thread, which registration finds from what their bodies use. One on another thread than
// the world's, which a joined thread may fill, runs there after the sync point: it issues no commands, writes no
// resources and looks up nothing.
System.exited({ query: Query.create({ with: [node] }) }, () => {});
System.exited({ query: Query.create({ with: [node, label] }) }, () => {});
System.exited({ query: Query.create({ with: [node, position] }) }, (row, context) => {
    row[node].remove();
    void [row[position], context.resources[document], context.resources[time]];
});
// On the world's thread, structs and its objects alike, it does.
System.exited({ query: Query.create({ with: [label, position] }), lookup: { labels: { query: Query.create({ with: [label] }) } } }, (row, { commands, resources, lookup }) => {
    resources[time] = lookup.labels(row.entity)?.[label].length ?? 0;
    commands.despawn(row.entity);
});
// An entered system runs on the world's thread: reading another thread's objects doesn't compile.
System.entered({ query: Query.create({ with: [label, position] }) }, (row, { commands }) => {
    void [row[label], row[position]];
    commands.despawn(row.entity);
});
// Only requiring another thread's objects places nothing; reading them, which the build infers, throws at declaration.
System.entered({ query: Query.create({ with: [node] }) }, () => {});
// A changes system runs on the world's thread: watching another thread's objects doesn't compile.
System.changes({ watch: [label, position] }, (_, { commands }) => { void commands; });
// @ts-expect-error a changes system watches no other thread's objects
System.changes({ watch: [node] }, () => {});

// The error names each object component and resource with its thread; data places nothing.
check<Equal<ThreadedBy<{ readonly components: { readonly changed: [typeof audio, typeof position] }; readonly resources: { readonly is: [typeof document, typeof time] } }>, { readonly [audio]: "threadsTypeTest"; readonly [document]: "main" }>>();

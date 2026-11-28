// © 2026 Adobe. MIT License. See /LICENSE for details.
/// <reference types="node" />
import { Observe } from "../../observe/index.js";
import { always } from "../../interface/resources/always.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld, recorderOf, type CreatedWorld } from "./create.js";
import { backToBack } from "./loop.js";
import type { FromThreadSystemsWorker, ToThreadSystemsWorker } from "./thread-systems-worker.fixture.js";
import { caption, changes, count, countThere, counted, paintObserved, paintObservedFails, paintReader, paintThere, paintsTogether, scenario, stall } from "./thread-systems.test-helper.js";
import { catchOutOfBand, reportOf, runReported } from "./outcomes.test-helper.js";

/**
 * Scenarios of systems on a joined worker, run built in node and from source in chromium: the same runs as an inline
 * world's, a worker that dies mid-task, one that never imported a system placed on it, and one that never yields.
 */

/** A system on the worker's thread, which only this module declares, so the worker never imported it. */
const onlyHere = System.create({ components: { query: Query.create({ with: [caption] }) } }, row => { void row[caption]; });

type Worker = {
    readonly ask: (message: ToThreadSystemsWorker, transfer?: readonly unknown[]) => Promise<FromThreadSystemsWorker>;
    /** The worker's next reply, asking nothing. */
    readonly next: () => Promise<FromThreadSystemsWorker>;
    readonly terminate: () => Promise<void>;
};

const workerFile = "./thread-systems-worker.fixture.js";

const start = (): Worker => {
    if (typeof globalThis.Worker === "function") {
        const worker = new globalThis.Worker(new URL("./thread-systems-worker.fixture.js", import.meta.url), { type: "module" });
        const next = (): Promise<FromThreadSystemsWorker> => new Promise(resolve => {
            worker.onmessage = (event: MessageEvent<FromThreadSystemsWorker>) => { if (!("protocol" in event.data)) resolve(event.data); };
        });
        return {
            ask: (message, transfer = []) => {
                const reply = next();
                worker.postMessage(message, { transfer: transfer.filter(port => port instanceof MessagePort) });
                return reply;
            },
            next,
            terminate: async () => worker.terminate(),
        };
    }
    const threads = globalThis.process.getBuiltinModule("node:worker_threads");
    const worker = new threads.Worker(new URL(workerFile, import.meta.url));
    const next = (): Promise<FromThreadSystemsWorker> => new Promise(resolve => {
        const reply = (data: FromThreadSystemsWorker): void => {
            if ("protocol" in data) return;
            worker.off("message", reply);
            resolve(data);
        };
        worker.on("message", reply);
    });
    return {
        ask: (message, transfer = []) => {
            const reply = next();
            worker.postMessage(message, transfer.filter(port => port instanceof threads.MessagePort));
            return reply;
        },
        next,
        terminate: async () => { await worker.terminate(); },
    };
};

/** The first value an observer gives that `accept` takes. */
const until = <T>(observe: Observe<T>, accept: (value: T) => boolean): Promise<T> => new Promise(resolve => {
    let done = false;
    const stop = observe(value => {
        if (done || !accept(value)) return;
        done = true;
        queueMicrotask(() => stop());
        resolve(value);
    });
});

const within = <T>(promise: Promise<T>, milliseconds: number, otherwise: T): Promise<T> =>
    Promise.race([promise, new Promise<T>(resolve => setTimeout(() => resolve(otherwise), milliseconds))]);

/** A world shared with a worker that joins it claiming "threadSystemsTest", once it joined. */
const joined = async (world: CreatedWorld): Promise<{ readonly worker: Worker }> => {
    const { port1, port2 } = new MessageChannel();
    const shared = world.share(port1);
    const worker = start();
    await worker.ask({ kind: "join", port: port2 }, [port2]);
    await shared;
    return { worker };
};

/** The scenario's results, inline and with the joined worker running the systems on its thread. */
export const sameResults = async () => {
    const inline = createWorld({ [workers]: 0 });
    const expected = await scenario(inline);
    await inline.dispose();
    const world = createWorld({ [workers]: 0 });
    const { worker } = await joined(world);
    const actual = await scenario(world, async entities => {
        const reply = await worker.ask({ kind: "objects", entities });
        return reply.kind === "objects" ? reply.objects : [];
    });
    await worker.terminate();
    await world.dispose();
    return { expected, actual };
};

/** A run whose system on the worker never finishes, while the worker is ended from outside: its report. */
export const diesMidTask = async () => {
    const world = createWorld({ [workers]: 0 });
    const { worker } = await joined(world);
    recorderOf(world);
    // Followed at once, so its rejection is handled as it comes.
    const reporting = reportOf(world, world.run(stall));
    await new Promise(resolve => setTimeout(resolve, 50));
    await worker.terminate();
    const report: Awaited<typeof reporting> | null = await within(reporting, 20000, null);
    // Placed here again once its claims are released: a run on the world's thread.
    const after = report === null ? null : await within(runReported(world, count), 20000, null);
    await world.dispose();
    return {
        report: report === null ? null : { failures: report.failures.map(failure => [failure.kind, failure.name, failure.message]), skipped: report.skipped },
        after: after === null ? null : after.failures.length,
    };
};

/**
 * Runs from the world's thread of systems on the joined worker: what a system's and an observer system's run there
 * resolves to, what one throwing there and one returning what can't be posted reject with, and that composites and ticks
 * of members returning values don't fail.
 */
export const valuesThere = async () => {
    using reported = catchOutOfBand();
    const world = createWorld({ [workers]: 0 });
    const { worker } = await joined(world);
    const rejected = (run: Promise<unknown>): Promise<string> => run.then(() => "resolved", (error: unknown) => error instanceof Error ? error.message : String(error));
    const result = {
        system: await world.run(paintThere),
        observer: await world.run(paintObserved),
        observerFails: await rejected(world.run(paintObservedFails)),
        unpostable: await rejected(world.run(paintReader)),
        composite: await world.run(paintsTogether),
        reported: 0,
    };
    await world.dispose();
    await worker.terminate();
    return { ...result, reported: reported.errors.length };
};

/** A worker claiming the thread of a system it never imported: why its join rejects, and why the world's share does. */
export const unimported = async () => {
    const world = createWorld({ [workers]: 0 });
    await world.run(onlyHere);
    const { port1, port2 } = new MessageChannel();
    const shared = world.share(port1).then(() => "joined", (error: unknown) => error instanceof Error ? error.message : String(error));
    const worker = start();
    const reply = await worker.ask({ kind: "refused", port: port2 }, [port2]);
    await worker.terminate();
    await world.dispose();
    return { joined: reply.kind === "refused" ? reply.message : null, shared: await shared };
};

/** Ticks of a world-only system, back to back, while the joined worker claiming a thread never yields: how many ran. */
export const neverYields = async (ticks: number) => {
    const driver = backToBack();
    const world = createWorld({ [workers]: 0, [always]: true }, { loop: driver });
    const { worker } = await joined(world);
    await worker.ask({ kind: "spin" });
    world.add(count);
    const counted = await within(until(Observe.resource(world, changes), value => value >= ticks), 20000, -1);
    await worker.terminate();
    await world.dispose();
    driver.close();
    return counted;
};

/**
 * The first value of a number an observer gives that reaches `target`, or -1 once it gave none for `milliseconds`: it
 * stopped, rather than went on slowly.
 */
const reachedOrStopped = (observe: Observe<number>, target: number, milliseconds: number): Promise<number> => new Promise(resolve => {
    let done = false;
    let changed = performance.now();
    const finish = (value: number): void => {
        if (done) return;
        done = true;
        clearInterval(watch);
        queueMicrotask(() => stop());
        resolve(value);
    };
    const watch = setInterval(() => { if (performance.now() - changed > milliseconds) finish(-1); }, milliseconds / 10);
    const stop = observe(value => {
        changed = performance.now();
        if (value >= target) finish(value);
    });
});

/**
 * Ticks of a system on the joined worker, back to back, each a task that follows the last closely: how many ran, or -1
 * once they stopped for 5 s, as when a wake notified no one.
 */
export const ticksThere = async (ticks: number) => {
    // Ticks once the worker is ended skip its systems, a "thread" failure reported out of band.
    using _reported = catchOutOfBand();
    const driver = backToBack();
    const world = createWorld({ [workers]: 0, [always]: true }, { loop: driver });
    const { worker } = await joined(world);
    world.add(countThere);
    const counted = await reachedOrStopped(Observe.resource(world, changes), ticks, 5000);
    await worker.terminate();
    await world.dispose();
    driver.close();
    return counted;
};

/**
 * Ticks of a system on the joined worker, back to back, while timers it queued one after another wait for it to return
 * to its event loop: the latest any ran, in milliseconds, and the most runs there once one was due before it ran; null
 * when they didn't all run within 20 s, as when it never returns.
 */
export const timerWhileTicking = async () => {
    // Ticks once the worker is ended skip its systems, a "thread" failure reported out of band.
    using _reported = catchOutOfBand();
    const driver = backToBack();
    const world = createWorld({ [workers]: 0, [always]: true }, { loop: driver });
    const { worker } = await joined(world);
    await worker.ask({ kind: "timers" });
    const fired = worker.next();
    world.add(counted);
    const reply = await within(fired, 20000, null);
    await worker.terminate();
    await world.dispose();
    driver.close();
    return { late: reply?.kind === "timers fired" ? reply.late : null, runs: reply?.kind === "timers fired" ? reply.runs : null };
};

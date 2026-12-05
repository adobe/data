// © 2026 Adobe. MIT License. See /LICENSE for details.
// Builds bevy/, the suite's scenarios on Bevy's ECS, with Cargo's release profile, and runs them on each lane, writing
// Google Benchmark's JSON of their medians to results/rust/<lane>/bevy.json.
//
//   node scripts/bevy.mjs [--lane single|threads] [--repetitions <n>] [--skip-build] [--sizes <a,b,…>] [--filter <prefix>]
//
// --filter runs only the benchmarks whose names start with it, replacing theirs in the lane's results and keeping the rest.
//
// - The single lane runs every benchmark the C++ libraries run on one thread; the threads lane runs the frames, every
//   system but render over its rows with par_iter_mut on Bevy's compute pool of a thread for every hardware thread.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const crate = join(root, "bevy");
const results = join(root, "results", "rust");

const threads = availableParallelism();

/** The suite's entity counts, every fourth power of two from 1 to 1M, and its largest, 2M. */
const defaultSizes = [1, 4, 16, 64, 256, 1024, 4096, 16384, 65536, 262144, 1048576, 2097152];

const options = (() => {
    const args = process.argv.slice(2);
    const value = name => {
        const at = args.indexOf(name);
        return at >= 0 ? args[at + 1] : undefined;
    };
    return {
        lanes: value("--lane") === undefined ? ["single", "threads"] : [value("--lane")],
        repetitions: Number(value("--repetitions") ?? 3),
        skipBuild: args.includes("--skip-build"),
        sizes: value("--sizes")?.split(",").map(Number) ?? defaultSizes,
        filter: value("--filter"),
    };
})();

const run = (command, args, settings = {}) => {
    console.log(`$ ${command} ${args.join(" ")}`);
    const result = spawnSync(command, args, { stdio: "inherit", ...settings });
    if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
};

const output = (command, args, settings = {}) => execFileSync(command, args, { encoding: "utf8", ...settings }).trim();

/** The version of each of Bevy's crates Cargo.lock resolved. */
const bevyVersions = () => {
    const lock = readFileSync(join(crate, "Cargo.lock"), "utf8");
    return Object.fromEntries([...lock.matchAll(/name = "(bevy_ecs|bevy_tasks)"\nversion = "([^"]+)"/g)].map(([, name, version]) => [name, version]));
};

if (!options.skipBuild) run("cargo", ["build", "--release", "--locked"], { cwd: crate });
const binary = join(crate, "target", "release", "ecs-benchmark-bevy");
const compiler = output("rustc", ["--version"]);
const machine = { cpu: cpus()[0]?.model ?? "unknown", threads, memory: `${Math.round(totalmem() / 2 ** 30)} GB`, platform: `${process.platform} ${process.arch}` };
for (const lane of options.lanes) {
    const directory = join(results, lane);
    mkdirSync(directory, { recursive: true });
    const out = join(directory, "bevy.json");
    const kept = options.filter === undefined || !existsSync(out) ? [] : JSON.parse(readFileSync(out, "utf8")).benchmarks.filter(entry => !entry.run_name.startsWith(options.filter));
    run(binary, ["--lane", lane, "--sizes", options.sizes.join(","), "--repetitions", String(options.repetitions), "--threads", String(threads), "--out", out, ...options.filter === undefined ? [] : ["--filter", options.filter]]);
    const report = JSON.parse(readFileSync(out, "utf8"));
    report.benchmarks = [...kept, ...report.benchmarks];
    report.context = {
        "framework.name": "bevy_ecs",
        "framework.version": bevyVersions().bevy_ecs,
        "ecs_benchmark.lane": lane,
        "ecs_benchmark.threads": lane === "threads" ? threads : 1,
        "ecs_benchmark.compiler": compiler,
        "ecs_benchmark.machine": machine,
    };
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
}

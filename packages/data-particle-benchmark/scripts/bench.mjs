// © 2026 Adobe. MIT License. See /LICENSE for details.
// Runs each implementation in a node process of its own, prints a markdown table, fastest first, and appends the run
// to results/<machine>.jsonl.
//
//   node scripts/bench.mjs [filter] [--particles <n>]

import { appendFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { arch, cpus, platform, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = join(root, "dist", "run", "run.js");
const args = process.argv.slice(2);
const at = args.indexOf("--particles");
const particles = at >= 0 ? args[at + 1] : "1000000";
const filter = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--particles");

const names = JSON.parse(execFileSync("node", [run, "--names"], { encoding: "utf8" }));
const results = [];
for (const name of names.filter(name => filter === undefined || new RegExp(filter).test(name))) {
    process.stderr.write(`${name}...\n`);
    const output = execFileSync("node", ["--max-old-space-size=16384", run, name, particles], { encoding: "utf8" });
    const line = output.split("\n").find(line => line.startsWith("result "));
    results.push(JSON.parse(line.slice("result ".length)));
}
results.sort((a, b) => a.fastest - b.fastest);
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain", "."], { cwd: root, encoding: "utf8" }).trim() !== "";
const machine = `${cpus()[0]?.model.trim()}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()} ${arch()}`;
const record = { date: new Date().toISOString(), commit: dirty ? `${commit}+` : commit, machine, node: process.version, results };
mkdirSync(join(root, "results"), { recursive: true });
appendFileSync(join(root, "results", `${machine.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.jsonl`), `${JSON.stringify(record)}\n`);
const floor = results.find(r => r.name === "memory floor");
const best = floor?.fastest ?? results[0]?.fastest ?? 1;
const format = value => value >= 100 ? Math.round(value).toLocaleString("en-US") : Number(value.toPrecision(3)).toString();
console.log(`| Implementation | Fastest ms | Median ms | ns per moved particle | × ${floor ? "memory floor" : "fastest"} |`);
console.log(`|---|---:|---:|---:|---:|`);
for (const r of results) {
    console.log(`| ${r.name} | ${format(r.fastest)} | ${format(r.median)} | ${format((r.fastest * 1e6) / r.moved)} | ${format(r.fastest / best)}× |`);
}

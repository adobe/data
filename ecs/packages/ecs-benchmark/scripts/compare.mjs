// © 2026 Adobe. MIT License. See /LICENSE for details.
// Merges results/cpp/<lane>/*.json, results/rust/<lane>/*.json and results/ours/<lane>.json into results/comparison.md: nanoseconds per entity, the
// median run's time divided by the benchmark's count of entities, by scenario and count. It also writes the overall
// ranking and the table of every scenario on one thread at 1M entities, as results/ranking.svg, results/scenarios.svg
// and the README's part between its `summary` markers.
//
//   node scripts/compare.mjs

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const results = join(root, "results");

const scenarios = [
    ["BM_ComplexSystemsUpdateMixedEntities", "7 systems, mixed entities"],
    ["BM_ComplexSystemsUpdate", "7 systems"],
    ["BM_SystemsUpdateMixedEntities", "2 systems, mixed entities"],
    ["BM_SystemsUpdate", "2 systems"],
    ["BM_CreateEntities", "create entities"],
    ["BM_DestroyEntities", "destroy entities"],
    ["BM_UnpackOneComponent", "get one component"],
    ["BM_UnpackTwoComponents", "get two components"],
    ["BM_UnpackThreeComponents", "get three components"],
    ["BM_RemoveAddComponent", "remove and add a component"],
    ["BM_ChangedComponents", "changed components"],
];

const read = path => JSON.parse(readFileSync(path, "utf8"));
const nanoseconds = { ns: 1, us: 1e3, ms: 1e6, s: 1e9 };

/** Each run's median time in nanoseconds, by "BM_X/N", from a Google Benchmark report. */
const mediansOf = report => new Map(report.benchmarks
    .filter(entry => entry.aggregate_name === "median" || (entry.run_type !== "aggregate" && entry.aggregate_name === undefined))
    .map(entry => [entry.run_name ?? entry.name, entry.real_time * nanoseconds[entry.time_unit ?? "ns"]]));

/** The native reports of a lane, C++ and Rust, by library, its binaries' results merged. */
const nativeLane = lane => {
    const byLibrary = new Map();
    for (const directory of ["cpp", "rust"].map(language => join(results, language, lane)).filter(existsSync)) {
        for (const file of readdirSync(directory).filter(name => name.endsWith(".json")).sort()) {
            const report = read(join(directory, file));
            const library = file.replace(/\.json$/, "").replace(/-(entities|extended|complex|through)$/, "");
            const merged = byLibrary.get(library) ?? { context: report.context, medians: new Map() };
            for (const [name, time] of mediansOf(report)) merged.medians.set(name, time);
            byLibrary.set(library, merged);
        }
    }
    return new Map([...byLibrary].sort(([a], [b]) => a.localeCompare(b)));
};

const ourLane = lane => {
    const path = join(results, "ours", `${lane}.json`);
    if (!existsSync(path)) return null;
    const report = read(path);
    return { context: report.context, medians: mediansOf(report) };
};

const labels = { bevy: "Bevy", entt: "EnTT", entityx: "EntityX", ginseng: "Ginseng", mustache: "mustache", flecs: "Flecs", "pico-ecs": "pico_ecs", "gaia-ecs": "gaia-ecs", oop: "OOP" };

const number = value => value === undefined ? "" : value >= 100 ? Math.round(value).toLocaleString("en-US") : Number(value.toPrecision(3)).toString();
const count = value => value >= 1048576 ? `${number(value / 1048576)}M` : value >= 1024 ? `${number(value / 1024)}K` : String(value);

const table = (columns, sizesOf) => {
    const lines = [];
    for (const [scenario, title] of scenarios) {
        const sizes = sizesOf(scenario, columns);
        if (sizes.length === 0) continue;
        lines.push(`### ${title} (\`${scenario}\`)`, "", "ns per entity; lower is faster. **Bold** is the fastest.", "");
        lines.push(`| Entities | ${columns.map(([label]) => label).join(" | ")} |`, `|---:|${columns.map(() => "---:").join("|")}|`);
        for (const size of sizes) {
            const values = columns.map(([, medians]) => medians.get(`${scenario}/${size}`)).map(time => time === undefined ? undefined : time / Math.max(1, size));
            const fastest = Math.min(...values.filter(value => value !== undefined));
            lines.push(`| ${count(size)} | ${values.map(value => value === undefined ? "" : value === fastest ? `**${number(value)}**` : number(value)).join(" | ")} |`);
        }
        lines.push("");
    }
    return lines.join("\n");
};

/** The seven systems of the 7-system benchmarks, in the order a frame runs them. */
const complexSystems = ["MovementSystem", "DataSystem", "MoreComplexSystem", "HealthSystem", "DamageSystem", "SpriteSystem", "RenderSystem"];

/**
 * Each system's cost in the 7-system benchmarks, at the largest count every column with `_Through_` frames has: a frame
 * through it less a frame through the one before, the last the whole benchmark's frame less the frame through the sixth.
 */
const systemsTable = columns => {
    const lines = [];
    for (const [scenario, title] of scenarios.filter(([name]) => name.startsWith("BM_ComplexSystemsUpdate"))) {
        const through = (medians, k, size) => k < 0 ? 0 : medians.get(k === complexSystems.length - 1 ? `${scenario}/${size}` : `${scenario}_Through_${complexSystems[k]}/${size}`);
        const timed = columns.filter(([, medians]) => [...medians.keys()].some(name => name.startsWith(`${scenario}_Through_`)));
        const size = Math.max(0, ...sizesOf(`${scenario}_Through_${complexSystems[0]}`, timed).filter(candidate => timed.every(([, medians]) => complexSystems.every((_, k) => through(medians, k, candidate) !== undefined))));
        if (timed.length === 0 || size === 0) continue;
        lines.push(`### Each system of ${title} at ${count(size)}`, "", "ns per entity a frame spends in each system; lower is faster. **Bold** is the fastest.", "");
        lines.push(`| System | ${timed.map(([label]) => label).join(" | ")} |`, `|:---|${timed.map(() => "---:").join("|")}|`);
        for (let k = 0; k < complexSystems.length; k++) {
            const values = timed.map(([, medians]) => (through(medians, k, size) - through(medians, k - 1, size)) / size);
            const fastest = Math.min(...values);
            lines.push(`| ${complexSystems[k]} | ${values.map(value => value === fastest ? `**${number(value)}**` : number(value)).join(" | ")} |`);
        }
        lines.push("");
    }
    return lines.join("\n");
};

const sizesOf = (scenario, columns) => [...new Set(columns.flatMap(([, medians]) => [...medians.keys()]
    .filter(name => name.startsWith(`${scenario}/`))
    .map(name => Number(name.slice(scenario.length + 1)))))].filter(size => size > 0).sort((a, b) => a - b);

const single = nativeLane("single");
const threaded = nativeLane("threads");
const js = ourLane("js");
const wasm = ourLane("wasm");
const measured = ourLane("threads");
/**
 * Adobe ECS on threads only where it was measured at the commit the WASM lane was, so its column doesn't set one version of
 * the ECS beside another.
 */
const threads = measured !== null && wasm !== null && measured.context["ecs_benchmark.commit"] === wasm.context["ecs_benchmark.commit"] ? measured : null;

const singleColumns = [
    ...[...single].map(([library, { medians }]) => [labels[library] ?? library, medians]),
    ...(js === null ? [] : [["Adobe ECS, JS", js.medians]]),
    ...(wasm === null ? [] : [["Adobe ECS, WASM", wasm.medians]]),
];
const threadsColumns = [
    ...[...threaded].map(([library, { medians }]) => [`${labels[library] ?? library}, ${threaded.get(library)?.context["ecs_benchmark.threads"]} threads`, medians]),
    ...(threads === null ? [] : [[`Adobe ECS, WASM, ${threads.context["ecs_benchmark.threads"]} threads`, threads.medians]]),
    ...(wasm === null ? [] : [["Adobe ECS, WASM, 1 thread", wasm.medians]]),
];

const anyContext = [...single].find(([library]) => library !== "bevy")?.[1].context;
const bevy = single.get("bevy")?.context;
const machine = anyContext?.["ecs_benchmark.machine"] ?? js?.context["ecs_benchmark.machine"];
const libraries = anyContext?.["ecs_benchmark.libraries"] ?? {};
const header = [
    "# Comparison",
    "",
    "Generated by `node scripts/compare.mjs` from `cpp/`, `rust/` and `ours/`; don't edit it by hand.",
    "",
    machine === undefined ? "" : `- **Machine:** ${machine.cpu}, ${machine.threads} hardware threads, ${machine.memory}, ${machine.platform}.`,
    anyContext === undefined ? "" : `- **C++:** ${anyContext["ecs_benchmark.compiler"]}, Release (\`-O3\`, LTO), the ecs_benchmark suite at \`${anyContext["ecs_benchmark.commit"].slice(0, 7)}\`; the median of Google Benchmark's repetitions.`,
    bevy === undefined ? "" : `- **Bevy:** \`bevy_ecs\` ${bevy["framework.version"]}, ${bevy["ecs_benchmark.compiler"]}, Cargo's release profile (\`opt-level = 3\`, LTO); the median of the repetitions, timed as Google Benchmark times.`,
    js === null ? "" : `- **Adobe ECS:** \`@adobe/ecs\` ${js.context["framework.version"]} at \`${js.context["ecs_benchmark.commit"]}\`${js.context["ecs_benchmark.dirty"] ? " with changes" : ""}, node ${js.context["ecs_benchmark.node"]}, the median of its timed runs.`,
    Object.keys(libraries).length === 0 ? "" : `- **Libraries fetched at:** ${Object.entries(libraries).map(([name, at]) => `${name} \`${at.slice(0, 7)}\``).join(", ")}.`,
].filter(line => line !== "").join("\n");

const text = [
    header,
    "## One thread",
    "Every library on one thread; Adobe ECS with kernels in JS, as a page without cross-origin isolation runs them, and in WASM.",
    table(singleColumns, sizesOf),
    systemsTable(singleColumns),
    "## Many threads",
    `The libraries whose threading the patch switches on, and Bevy with \`par_iter_mut\`, against ${threads === null ? "Adobe ECS on one thread for scale; Adobe ECS on its worker pool is left out until it's measured at the commit the WASM lane was" : "Adobe ECS on its worker pool, and Adobe ECS on one thread for scale"}. The C++ suite runs only its frames on several threads.`,
    table(threadsColumns, sizesOf),
    systemsTable(threadsColumns),
].join("\n\n");
writeFileSync(join(results, "comparison.md"), `${text}\n`);
console.log(`wrote ${join(results, "comparison.md")}`);

// ---- The summary: every scenario on one thread at 1M entities, and the ranking ----

const summarySize = 1048576;

/** Each scenario's weight in the overall score; a frame's work recurs every frame, so frames weigh most. */
const weights = {
    BM_ComplexSystemsUpdate: 3, BM_ComplexSystemsUpdateMixedEntities: 3, BM_SystemsUpdate: 3, BM_SystemsUpdateMixedEntities: 3,
    BM_ChangedComponents: 2,
    BM_CreateEntities: 1, BM_DestroyEntities: 1, BM_UnpackOneComponent: 1, BM_UnpackTwoComponents: 1, BM_UnpackThreeComponents: 1, BM_RemoveAddComponent: 1,
};

/**
 * Notes, for the ECS's developers, on scenarios where Adobe ECS isn't the fastest: whether a material gain is left. The
 * table marks Adobe ECS with the note's stars.
 */
const notes = {
    BM_ComplexSystemsUpdate: "Further improvement of Adobe ECS is unlikely, because each kernel runs as fast as the same loop written by hand in WASM, and the rest is WASM on V8 against clang's native code, whose scalar loops are about 20% faster. The one lead is vectorizing `DataSystem`'s loads of rows of mixed types, about 0.1 to 0.2 ns for a large change to the vectorizer.",
    BM_ComplexSystemsUpdateMixedEntities: "Further improvement of Adobe ECS is unlikely, for the same reasons as 7 systems: Adobe ECS is level with Flecs, and mustache's lead is native code.",
    BM_SystemsUpdate: "Further improvement of Adobe ECS is unlikely, because `MovementSystem` runs at the floor of hand-written WASM, 0.206 ns a row against 0.167 natively.",
    BM_SystemsUpdateMixedEntities: "Further improvement of Adobe ECS is unlikely, as for 2 systems.",
    BM_UnpackOneComponent: "Adobe ECS could improve a little at most, because what's left is the lookup's checks of generation, archetype and row, and its reads of memory; leaving out the generation check altogether saved only about 0.2 ns. EnTT's sparse set checks with one indexed read; matching it means less safety or another storage.",
    BM_ChangedComponents: "Adobe ECS could improve somewhat, in the writer. The `changed` filter's sum costs about 0.15 ns an entity, ahead of Bevy's whole frame; the writer, stepping through the entities by 128 and writing each position through a lookup, as EnTT and Bevy do, about 0.2, most of it waiting on memory: each entity it reaches has its record, its position and its changed tick in lines of their own.",
};

const libraryLabel = library => labels[library] ?? library;
const ranked = singleColumns.filter(([label]) => label !== "OOP");
const valueAt = (medians, scenario) => {
    const time = medians.get(`${scenario}/${summarySize}`);
    return time === undefined ? undefined : time / summarySize;
};
const rows = scenarios.map(([scenario, title]) => {
    const values = singleColumns.map(([, medians]) => valueAt(medians, scenario));
    const fastest = Math.min(...values.filter((value, k) => value !== undefined && singleColumns[k][0] !== "OOP"));
    return { scenario, title, values, fastest };
});
const scores = ranked.map(([label, medians]) => {
    let logs = 0;
    let weight = 0;
    let count = 0;
    for (const { scenario, fastest } of rows) {
        const value = valueAt(medians, scenario);
        if (value === undefined) continue;
        logs += weights[scenario] * Math.log(value / fastest);
        weight += weights[scenario];
        count++;
    }
    return { label, score: Math.exp(logs / weight), count };
}).sort((a, b) => a.score - b.score);

const escape = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const font = `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"`;

const rankingSvg = () => {
    const width = 760, rowHeight = 30, top = 44, left = 170, barWidth = 470;
    const worst = Math.max(...scores.map(({ score }) => score));
    const height = top + scores.length * rowHeight + 16;
    const bars = scores.map(({ label, score, count }, k) => {
        const y = top + k * rowHeight;
        const length = Math.max(4, (Math.log(score) / Math.log(worst * 1.15) + 0.04) * barWidth);
        const colour = score < 1.25 ? "#2da44e" : score < 2 ? "#57ab5a" : score < 5 ? "#d4a72c" : "#cf222e";
        return [
            `<text x="${left - 10}" y="${y + 19}" text-anchor="end" font-size="14" fill="#24292f">${k + 1}. ${escape(label)}</text>`,
            `<rect x="${left}" y="${y + 5}" width="${length.toFixed(1)}" height="20" rx="4" fill="${colour}"/>`,
            `<text x="${left + length + 8}" y="${y + 19}" font-size="13" fill="#57606a">${score.toFixed(2)}×${count < rows.length ? `  (${count} of ${rows.length})` : ""}</text>`,
        ].join("");
    });
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${font}>`,
        `<rect width="${width}" height="${height}" rx="8" fill="#ffffff"/>`,
        `<text x="16" y="26" font-size="16" font-weight="600" fill="#24292f">Overall, one thread, 1M entities: weighted geometric mean of time ÷ fastest (1.00× is fastest)</text>`,
        ...bars,
        "</svg>",
    ].join("\n");
};

const shade = (value, fastest) => value === undefined ? "#f6f8fa" : value === fastest ? "#2da44e" : value >= 5 * fastest ? "#cf222e" : value >= 2 * fastest ? "#d4a72c" : "#dafbe1";
const ink = (value, fastest) => value === undefined ? "#8c959f" : value === fastest || value >= 2 * fastest ? "#ffffff" : "#24292f";

const scenariosSvg = () => {
    const first = 220, column = 78, rowHeight = 28, top = 84;
    const width = first + singleColumns.length * column + 12;
    const height = top + rows.length * rowHeight + 40;
    const header = singleColumns.map(([label], k) => {
        const lines = label.split(", ");
        const x = first + k * column + column / 2;
        return lines.map((line, n) => `<text x="${x}" y="${top - 12 - (lines.length - 1 - n) * 15}" text-anchor="middle" font-size="12" font-weight="600" fill="#24292f">${escape(line)}</text>`).join("");
    });
    const cells = rows.flatMap(({ title, values, fastest }, r) => {
        const y = top + r * rowHeight;
        return [
            `<text x="12" y="${y + 18}" font-size="13" fill="#24292f">${escape(title)}</text>`,
            ...values.map((value, k) => [
                `<rect x="${first + k * column + 2}" y="${y + 2}" width="${column - 4}" height="${rowHeight - 4}" rx="4" fill="${shade(value, fastest)}"/>`,
                `<text x="${first + k * column + column / 2}" y="${y + 18}" text-anchor="middle" font-size="12" fill="${ink(value, fastest)}">${value === undefined ? "–" : number(value)}</text>`,
            ].join("")),
        ];
    });
    const legend = [["#2da44e", "fastest"], ["#dafbe1", "under 2×"], ["#d4a72c", "2× to 5×"], ["#cf222e", "5× or more"], ["#f6f8fa", "not run"]]
        .map(([colour, text], k) => `<rect x="${12 + k * 130}" y="${height - 28}" width="14" height="14" rx="3" fill="${colour}" stroke="#d0d7de"/><text x="${32 + k * 130}" y="${height - 16}" font-size="12" fill="#57606a">${text}</text>`);
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${font}>`,
        `<rect width="${width}" height="${height}" rx="8" fill="#ffffff"/>`,
        `<text x="12" y="26" font-size="16" font-weight="600" fill="#24292f">ns per entity, one thread, 1M entities; lower is faster</text>`,
        ...header, ...cells, ...legend,
        "</svg>",
    ].join("\n");
};

const markdownSummary = () => {
    const bar = score => "█".repeat(Math.max(1, Math.round(20 * Math.log(score + 1) / Math.log(Math.max(...scores.map(entry => entry.score)) + 1))));
    const ranking = [
        "| Rank | Library | Score | |",
        "|---:|:---|---:|:---|",
        ...scores.map(({ label, score, count }, k) => `| ${k + 1} | ${label} | ${score.toFixed(2)}×${count < rows.length ? ` (${count} of ${rows.length})` : ""} | \`${bar(score)}\` |`),
    ];
    const ours = singleColumns.findIndex(([label]) => label === "Adobe ECS, WASM");
    const starred = rows.filter(({ scenario, values, fastest }) => ours >= 0 && values[ours] !== undefined && values[ours] !== fastest && notes[scenario] !== undefined);
    const stars = new Map(starred.map(({ scenario }, k) => [scenario, "\\*".repeat(k + 1)]));
    const cell = (value, fastest, k, scenario) => {
        if (value === undefined) return "–";
        const mark = value === fastest ? "🟢 " : value >= 5 * fastest ? "🔴 " : value >= 2 * fastest ? "🟠 " : "";
        const text = value === fastest ? `**${number(value)}**` : number(value);
        return `${mark}${text}${k === ours && stars.has(scenario) ? stars.get(scenario) : ""}`;
    };
    const table = [
        `| Scenario | ${singleColumns.map(([label]) => label).join(" | ")} |`,
        `|:---|${singleColumns.map(() => "---:").join("|")}|`,
        ...rows.map(({ scenario, title, values, fastest }) => `| ${title} | ${values.map((value, k) => cell(value, fastest, k, scenario)).join(" | ")} |`),
    ];
    const footnotes = starred.map(({ scenario, title }) => `${stars.get(scenario)} **${title}:** ${notes[scenario]}`);
    return [
        "![Overall ranking](results/ranking.svg)",
        "",
        ...ranking,
        "",
        `A library's score is the weighted geometric mean, over the scenarios it runs, of its time ÷ the fastest time in each, so 1.00× is the fastest everywhere. Frames weigh 3 each, since an app pays for them every frame; changed components 2, also work of every frame; create, destroy, remove-and-add and each get 1. A library missing scenarios is scored over those it runs, shown as \`(n of ${rows.length})\`: the suite runs neither destroy nor remove-and-add on mustache, and EntityX, Ginseng and pico_ecs have no change detection of their own. The OOP baseline isn't an ECS and isn't ranked.`,
        "",
        "![Every scenario at 1M entities](results/scenarios.svg)",
        "",
        "ns per entity, one thread, 1M entities. 🟢 **fastest**, 🟠 2× the fastest or more, 🔴 5× or more, – not run. Adobe ECS's stars mark the notes below the table.",
        "",
        ...table,
        "",
        ...footnotes.flatMap((line, k) => k === footnotes.length - 1 ? [line] : [line, ""]),
    ].join("\n");
};

writeFileSync(join(results, "ranking.svg"), `${rankingSvg()}\n`);
writeFileSync(join(results, "scenarios.svg"), `${scenariosSvg()}\n`);
const readmePath = join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const start = "<!-- summary: generated by scripts/compare.mjs -->";
const end = "<!-- /summary -->";
if (readme.includes(start) && readme.includes(end)) {
    writeFileSync(readmePath, `${readme.slice(0, readme.indexOf(start) + start.length)}\n\n${markdownSummary()}\n\n${readme.slice(readme.indexOf(end))}`);
    console.log(`wrote the summary into ${readmePath}`);
}
console.log(`wrote ${join(results, "ranking.svg")} and ${join(results, "scenarios.svg")}`);

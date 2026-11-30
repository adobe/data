// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Compiler } from "@adobe/ecs/compiler";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/** A test's timeout only guards against a hang, which no test asserts on: long enough for a machine busy elsewhere. */
const timeouts = { testTimeout: 30000, hookTimeout: 30000 };

// Two groups, one after the other: `*.test.ts` in node, files in parallel; then `*.browser.test.ts` in chromium, a
// file at a time.
export default defineConfig({
    test: {
        projects: [
            {
                plugins: [Compiler.plugin()],
                test: {
                    ...timeouts,
                    name: "node",
                    include: ["src/**/*.test.ts"],
                    exclude: ["src/**/*.browser.test.ts", "**/node_modules/**"],
                    sequence: { groupOrder: 0 },
                },
            },
            {
                plugins: [Compiler.plugin()],
                test: {
                    ...timeouts,
                    name: "browser",
                    globalSetup: ["vitest.documents.ts"],
                    include: ["src/**/*.browser.test.ts"],
                    fileParallelism: false,
                    sequence: { groupOrder: 1 },
                    browser: {
                        enabled: true,
                        provider: playwright({ launchOptions: { channel: "chromium" } }),
                        headless: true,
                        viewport: { width: 1400, height: 900 },
                        instances: [{ browser: "chromium" }],
                    },
                },
            },
        ],
    },
});

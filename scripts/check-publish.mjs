// © 2026 Adobe. MIT License. See /LICENSE for details.
//
// Checks what each publishable package (private: false) would actually publish, with publint: every entry its
// package.json names (exports, main, types) is in the packed tarball, and exports list `types` first so TypeScript
// resolves them. Run after `pnpm -r run build`, since the entries point at build output. CI runs it, and so does
// `pnpm publish` before anything is published. Like the other workspace checks, it never names a package.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publint } from "publint";
import { formatMessage } from "publint/utils";

const packagesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages");

let failed = false;
for (const name of readdirSync(packagesDir).sort()) {
  const pkgDir = join(packagesDir, name);
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  } catch {
    continue; // not a package directory
  }
  if (pkg.private !== false) continue;
  const { messages } = await publint({ pkgDir, level: "error", pack: "pnpm" });
  if (messages.length === 0) {
    console.log(`${pkg.name}: OK`);
    continue;
  }
  failed = true;
  for (const message of messages) console.error(`${pkg.name}: ${formatMessage(message, pkg, { color: false })}`);
}

if (failed) {
  console.error("Publish check failed: fix the packages above before publishing.");
  process.exit(1);
}

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import {
  captureSession,
  diffSources,
  formatCaptureReport,
  initializeBundle,
  inspectProject,
  validateBundle,
} from "../extensions/core.ts";

const execFileAsync = promisify(execFileCb);

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), "pi-okf-"));
}

async function runGit(cwd: string, args: string[]): Promise<void> {
  await execFileAsync("git", args, { cwd });
}

test("initializeBundle creates reserved files without overwriting them", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));

  const first = await initializeBundle(join(root, "okf"));
  assert.deepEqual(first.created.sort(), ["index.md", "log.md"]);

  const indexPath = join(root, "okf", "index.md");
  await writeFile(indexPath, "# Kept\n", "utf8");
  const second = await initializeBundle(join(root, "okf"));

  assert.deepEqual(second.created, []);
  assert.deepEqual(second.existing.sort(), ["index.md", "log.md"]);
  assert.equal(await readFile(indexPath, "utf8"), "# Kept\n");
});

test("catalog validation accepts complete concept metadata and catches broken links", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundle = join(root, "okf");
  await initializeBundle(bundle);
  await writeFile(
    join(bundle, "metrics", "mrr.md"),
    `---
type: Metric
title: Monthly recurring revenue
description: Verified recurring revenue metric.
resource: analytics/metrics/mrr
tags: revenue
timestamp: 2026-07-17T00:00:00Z
---

See [the log](/log.md).\n`,
    "utf8",
  );

  const invalid = await validateBundle(bundle);
  assert.ok(invalid.errors.some((issue) => issue.message.includes('"tags"')));

  await writeFile(
    join(bundle, "metrics", "mrr.md"),
    `---
type: Metric
title: Monthly recurring revenue
description: Verified recurring revenue metric.
resource: analytics/metrics/mrr
tags: [revenue, recurring]
timestamp: 2026-07-17T00:00:00Z
---

See [the log](/log.md) and [missing](/metrics/missing.md).\n`,
    "utf8",
  );

  const report = await validateBundle(bundle);
  assert.deepEqual(report.errors, []);
  assert.ok(report.warnings.some((issue) => issue.message.includes("/metrics/missing.md")));
});

test("core validation accepts only the required type while catalog is intentionally stricter", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundle = join(root, "okf");
  await initializeBundle(bundle);
  await writeFile(join(bundle, "tables", "accounts.md"), "---\ntype: Table\n---\n\n# Accounts\n", "utf8");

  assert.deepEqual((await validateBundle(bundle, "core")).errors, []);
  assert.ok((await validateBundle(bundle, "catalog")).errors.length > 0);
});

test("inspectProject reports likely source artifacts and ignores node_modules", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "schema.sql"), "create table subscriptions ();", "utf8");
  await writeFile(join(root, "product-notes.md"), "# Product", "utf8");
  await writeFile(join(root, "node_modules", "hidden.sql"), "ignored", "utf8").catch(async () => {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(root, "node_modules"), { recursive: true });
    await writeFile(join(root, "node_modules", "hidden.sql"), "ignored", "utf8");
  });

  const report = await inspectProject(root);
  assert.deepEqual(report.candidates.map((candidate) => candidate.path).sort(), ["product-notes.md", "schema.sql"]);
});

test("diffSources reports modified, staged, deleted, and untracked files relative to HEAD", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));

  await runGit(root, ["init", "-q", "-b", "main"]);
  await runGit(root, ["config", "user.email", "ci@example.com"]);
  await runGit(root, ["config", "user.name", "CI"]);

  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src", "keep.ts"), "export const keep = 1;\n", "utf8");
  await writeFile(join(root, "src", "delete-me.ts"), "export const doomed = 1;\n", "utf8");
  await runGit(root, ["add", "."]);
  await runGit(root, ["commit", "-q", "-m", "initial"]);

  // Modify, stage a new file, delete, and add a new untracked file.
  await writeFile(join(root, "src", "keep.ts"), "export const keep = 2;\n", "utf8");
  await writeFile(join(root, "new-untracked.md"), "# New\n", "utf8");
  await rm(join(root, "src", "delete-me.ts"));
  await writeFile(join(root, "staged-and-added.txt"), "staged\n", "utf8");
  await runGit(root, ["add", "staged-and-added.txt"]);

  const report = await diffSources(root);
  assert.equal(report.notARepository, false);
  assert.equal(report.base, "HEAD");
  assert.equal(report.includeUntracked, true);

  const byPath = new Map(report.changedFiles.map((entry) => [entry.path, entry.status] as const));
  assert.equal(byPath.get("src/keep.ts"), "modified");
  assert.equal(byPath.get("staged-and-added.txt"), "added");
  assert.equal(byPath.get("src/delete-me.ts"), "deleted");
  assert.equal(byPath.get("new-untracked.md"), "untracked");
});

test("diffSources respects path scope and omits untracked files when disabled", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));

  await runGit(root, ["init", "-q", "-b", "main"]);
  await runGit(root, ["config", "user.email", "ci@example.com"]);
  await runGit(root, ["config", "user.name", "CI"]);
  await runGit(root, ["commit", "--allow-empty", "-q", "-m", "empty"]);

  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "docs"), { recursive: true });
  await writeFile(join(root, "src", "feature.ts"), "// hi\n", "utf8");
  await writeFile(join(root, "docs", "notes.md"), "## Notes\n", "utf8");

  const scoped = await diffSources(root, { path: "src" });
  assert.deepEqual(
    scoped.changedFiles.map((entry) => entry.path),
    ["src/feature.ts"],
  );

  const withoutUntracked = await diffSources(root, { includeUntracked: false });
  assert.equal(withoutUntracked.changedFiles.length, 0);
});

test("diffSources returns an empty report when run outside a git repository", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));

  const report = await diffSources(root);
  assert.equal(report.notARepository, true);
  assert.deepEqual(report.changedFiles, []);
});

test("captureSession writes a dated entry inside log.md", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));

  const bundle = join(root, "okf");
  await initializeBundle(bundle);

  const report = await captureSession(
    bundle,
    {
      title: "Subscription model",
      summary: "Established the source of truth for subscription state.",
      decisions: ["Use the application schema as the authoritative source."],
      questions: ["Confirm the retention policy with the data team."],
    },
    new Date("2026-07-29T12:34:56Z"),
  );

  assert.equal(report.date, "2026-07-29");
  // initializeBundle already wrote log.md, so captureSession reports created=false.
  assert.equal(report.created, false);
  const log = await readFile(report.file, "utf8");
  assert.ok(log.includes("## 2026-07-29"));
  assert.ok(log.includes("**Session: Subscription model**"));
  assert.ok(log.includes("Use the application schema as the authoritative source."));
  assert.ok(log.includes("Confirm the retention policy with the data team."));
  assert.equal(report.validation.errors.length, 0);
});

test("captureSession reports created=true when the bundle dir had no log.md", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundle = join(root, "okf");
  await mkdir(bundle, { recursive: true });

  const report = await captureSession(bundle, { summary: "First capture." }, new Date("2026-07-29T12:34:56Z"));
  assert.equal(report.created, true);
  assert.ok(report.file.endsWith("log.md"));
});

test("captureSession inserts into an existing same-day log without duplicating headings", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundle = join(root, "okf");
  await initializeBundle(bundle);

  await captureSession(bundle, { title: "Earlier", summary: "Earlier work." }, new Date("2026-07-29T09:00:00Z"));
  const second = await captureSession(bundle, { title: "Later", summary: "Later work." }, new Date("2026-07-29T17:00:00Z"));

  const log = await readFile(second.file, "utf8");
  const matches = log.match(/^## 2026-07-29$/gm) ?? [];
  assert.equal(matches.length, 1);
  assert.ok(log.indexOf("Session: Later") < log.indexOf("Session: Earlier"));
});

test("formatCaptureReport mentions the captured file and validation summary", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const bundle = join(root, "okf");
  await initializeBundle(bundle);

  const report = await captureSession(bundle, { summary: "Did things" }, new Date("2026-07-30T08:00:00Z"));
  const text = formatCaptureReport(report);
  assert.ok(text.includes("Captured session to"));
  assert.ok(text.includes("2026-07-30"));
  assert.ok(text.includes("OKF catalog validation"));
});

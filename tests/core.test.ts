import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { initializeBundle, inspectProject, validateBundle } from "../extensions/core.ts";

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), "pi-okf-"));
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

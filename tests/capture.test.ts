import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { captureSession, formatCaptureReport } from "../src/capture.js";
import { validateBundle } from "../src/validate.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const runCli = (args: string[], cwd = root) => {
  try {
    const stdout = execFileSync(
      process.execPath,
      ["--import", "tsx", join(root, "src/cli.ts"), ...args],
      { cwd, encoding: "utf8" },
    );
    return { code: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
  }
};

const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "pi-okf-capture-"));
  temps.push(d);
  return d;
}

describe("captureSession", () => {
  it("creates a valid dated log entry", async () => {
    const dir = await tempDir();
    const report = await captureSession(
      join(dir, "okf"),
      {
        title: "Subscription model decision",
        summary: "Established the source of truth for subscription state.",
        decisions: ["Use the application schema as the authoritative source."],
        changes: ["Documented the subscription state transition."],
        questions: ["Confirm the retention policy with the data team."],
      },
      new Date("2026-07-29T12:34:56Z"),
    );
    const log = await readFile(join(dir, "okf", "log.md"), "utf8");

    expect(report.created).toBe(true);
    expect(report.date).toBe("2026-07-29");
    expect(report.validation.ok).toBe(true);
    expect(log).toContain("## 2026-07-29");
    expect(log).toContain("**Session: Subscription model decision**");
    expect(log).toContain("Use the application schema as the authoritative source.");
    expect(log).toContain("Confirm the retention policy with the data team.");
  });

  it("prepends same-day captures without duplicating the date group", async () => {
    const dir = await tempDir();
    const bundle = join(dir, "okf");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(bundle, { recursive: true });
    await writeFile(
      join(bundle, "log.md"),
      "# Bundle Update Log\n\n## 2026-07-29\n\n* **Session: Earlier** (2026-07-29T09:00:00Z)\n  * **Summary**: Earlier work.\n",
      "utf8",
    );

    await captureSession(
      bundle,
      { title: "Later", summary: "Later work." },
      new Date("2026-07-29T17:00:00Z"),
    );
    const log = await readFile(join(bundle, "log.md"), "utf8");

    expect(log.match(/^## 2026-07-29$/gm)).toHaveLength(1);
    expect(log.indexOf("Session: Later")).toBeLessThan(log.indexOf("Session: Earlier"));
  });

  it("keeps date groups newest first", async () => {
    const dir = await tempDir();
    const bundle = join(dir, "okf");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(bundle, { recursive: true });
    await writeFile(
      join(bundle, "log.md"),
      "# Bundle Update Log\n\n## 2026-07-28\n\n* **Session: Earlier** (2026-07-28T09:00:00Z)\n  * **Summary**: Earlier work.\n",
      "utf8",
    );

    await captureSession(bundle, { summary: "New work." }, new Date("2026-07-29T17:00:00Z"));
    const log = await readFile(join(bundle, "log.md"), "utf8");

    expect(log.indexOf("## 2026-07-29")).toBeLessThan(log.indexOf("## 2026-07-28"));
  });

  it("rejects empty summary", async () => {
    const dir = await tempDir();
    await expect(
      captureSession(join(dir, "okf"), { summary: "   " }),
    ).rejects.toThrow(/non-empty summary/);
  });
});

describe("formatCaptureReport", () => {
  it("includes file path and validation result", async () => {
    const dir = await tempDir();
    const report = await captureSession(join(dir, "okf"), { summary: "Did things" });
    const text = formatCaptureReport(report);
    expect(text).toContain(`Captured session to ${report.file}`);
    expect(text).toContain(report.date);
  });
});

describe("capture CLI", () => {
  it("writes a dated entry from CLI flags", async () => {
    const dir = await tempDir();
    const bundle = join(dir, "okf");
    const result = runCli([
      "capture",
      bundle,
      "--summary",
      "Captured via CLI",
      "--title",
      "CLI capture test",
      "--decision",
      "Documented the new flag handling.",
    ]);
    expect(result.code).toBe(0);
    const log = await readFile(join(bundle, "log.md"), "utf8");
    expect(log).toContain("**Session: CLI capture test**");
    expect(log).toContain("Captured via CLI");
    expect(log).toContain("Documented the new flag handling.");
  });

  it("refuses to run without --summary", async () => {
    const dir = await tempDir();
    const bundle = join(dir, "okf");
    const result = runCli(["capture", bundle]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/--summary is required/);
  });

  it("refuses to run without a bundle path", () => {
    const result = runCli(["capture"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/Usage: pi-okf capture/);
  });
});

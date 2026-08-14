import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it } from "vitest";
import { initBundle } from "../src/init.js";
import { packBundle } from "../src/pack.js";
import { exitCodeFor, validateBundle } from "../src/validate.js";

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
    const e = err as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      code: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
};

const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "pi-okf-"));
  temps.push(d);
  return d;
}

describe("validate examples", () => {
  it("minimal-bundle exits 0 and prints OK", () => {
    const result = runCli(["validate", "examples/minimal-bundle"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^OK/m);
  });

  it("broken-bundle exits 1 with §2.2 citation and file path", () => {
    const result = runCli(["validate", "examples/broken-bundle"]);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/§2\.2 item [12]/);
    expect(result.stdout + result.stderr).toMatch(/\S+\.md:/);
  });

  it("soft-violation-bundle exits 2 with warnings only", () => {
    const result = runCli(["validate", "examples/soft-violation-bundle"]);
    expect(result.code).toBe(2);
    expect(result.stdout).toMatch(/WARN/);
    expect(result.stdout).not.toMatch(/^ERROR /m);
  });
});

describe("init + validate", () => {
  it("init then validate exits 0", async () => {
    const dir = await tempDir();
    const result = runCli(["init", "my-bundle", "--dir", dir]);
    expect(result.code).toBe(0);
    const v = runCli(["validate", join(dir, "my-bundle")]);
    expect(v.code).toBe(0);
    expect(v.stdout).toMatch(/^OK/m);
  });
});

describe("pack", () => {
  it("produces a valid .okf zip", async () => {
    const dir = await tempDir();
    const out = join(dir, "minimal-bundle.okf");
    const result = runCli([
      "pack",
      "examples/minimal-bundle",
      "--out",
      out,
    ]);
    expect(result.code).toBe(0);
    const st = await stat(out);
    expect(st.size).toBeGreaterThan(20);
    const zip = new AdmZip(out);
    const names = zip.getEntries().map((e) => e.entryName);
    expect(names.some((n) => n.endsWith("hello.md"))).toBe(true);
  });
});

describe("library API", () => {
  it("validateBundle hard-fails missing type", async () => {
    const report = await validateBundle(join(root, "examples/broken-bundle"));
    expect(report.errors.length).toBeGreaterThan(0);
    expect(report.errors.some((e) => e.rule.includes("§2.2"))).toBe(true);
    expect(exitCodeFor(report)).toBe(1);
  });

  it("soft bundle has warnings and exit 2", async () => {
    const report = await validateBundle(
      join(root, "examples/soft-violation-bundle"),
    );
    expect(report.errors).toEqual([]);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(exitCodeFor(report)).toBe(2);
  });

  it("missing concept frontmatter is a hard error", async () => {
    const dir = await tempDir();
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "index.md"),
      '---\nokf_version: "0.2"\n---\n\n# Bundle\n\n* [X](x.md) - x\n',
      "utf8",
    );
    await writeFile(join(dir, "x.md"), "# No frontmatter\n", "utf8");
    const report = await validateBundle(dir);
    expect(report.errors.some((e) => e.message.includes("frontmatter"))).toBe(true);
  });

  it("initBundle creates reserved + concept files", async () => {
    const dir = await tempDir();
    const result = await initBundle({ name: "t", dir });
    expect(result.created.sort()).toEqual([
      "concept.md",
      "index.md",
      "log.md",
    ]);
    const report = await validateBundle(result.bundlePath);
    expect(report.errors).toEqual([]);
  });

  it("packBundle writes zip via API", async () => {
    const dir = await tempDir();
    const out = join(dir, "x.okf");
    const result = await packBundle(join(root, "examples/minimal-bundle"), {
      out,
    });
    expect(result.bytes).toBeGreaterThan(0);
    expect(new AdmZip(out).getEntries().length).toBeGreaterThan(0);
  });
});

describe("index.md", () => {
  it("rejects nested index.md with frontmatter", async () => {
    const dir = await tempDir();
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(join(dir, "metrics"), { recursive: true });
    await writeFile(
      join(dir, "index.md"),
      '---\nokf_version: "0.2"\n---\n\n# Bundle\n\n* [Metrics](metrics/index.md) - metrics\n',
      "utf8",
    );
    await writeFile(
      join(dir, "metrics", "index.md"),
      '---\nokf_version: "0.1"\n---\n\nNo entries.\n',
      "utf8",
    );
    const report = await validateBundle(dir);
    expect(
      report.errors.some((e) => e.message.includes("Only the bundle-root")),
    ).toBe(true);
  });

  it("requires okf_version on root index frontmatter", async () => {
    const dir = await tempDir();
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.md"), "---\ntitle: Bundle\n---\n\n# Bundle\n\n* [X](x.md) - x\n", "utf8");
    const report = await validateBundle(dir);
    expect(report.errors.some((e) => e.message.includes("okf_version"))).toBe(true);
  });
});

describe("--spec-info", () => {
  it("prints OKF v0.2 pin", () => {
    const result = runCli(["--spec-info"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/0\.2/);
    expect(result.stdout).toMatch(/knowledge-catalog/);
  });
});

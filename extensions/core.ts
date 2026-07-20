import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { parseDocument } from "yaml";

export const REQUIRED_CATALOG_FIELDS = [
  "type",
  "title",
  "description",
  "resource",
  "tags",
  "timestamp",
] as const;

const RESERVED_FILENAMES = new Set(["index.md", "log.md"]);
const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  ".next",
  "coverage",
  "vendor",
]);
const SOURCE_DIRECTORIES = new Set([
  "docs",
  "doc",
  "documentation",
  "schema",
  "schemas",
  "database",
  "db",
  "migrations",
  "analytics",
  "dashboards",
  "dashboard",
  "metrics",
  "data",
  "models",
]);
const SOURCE_EXTENSIONS = new Set([".sql", ".dbml", ".prisma", ".yaml", ".yml", ".json", ".csv"]);
const MARKDOWN_LINK = /\[[^\]]+\]\((\/[^)\s#]+)(?:#[^)\s]+)?\)/g;

export type ValidationProfile = "core" | "catalog";

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationReport {
  bundlePath: string;
  profile: ValidationProfile;
  filesChecked: number;
  conceptFiles: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface InitReport {
  bundlePath: string;
  created: string[];
  existing: string[];
}

export interface InspectionReport {
  rootPath: string;
  scannedFiles: number;
  truncated: boolean;
  candidates: Array<{ category: string; path: string }>;
}

export function resolveFromCwd(cwd: string, requestedPath = "okf"): string {
  const raw = requestedPath.replace(/^@/, "");
  return resolve(cwd, raw);
}

export async function initializeBundle(bundlePath: string): Promise<InitReport> {
  const root = resolve(bundlePath);
  const report: InitReport = { bundlePath: root, created: [], existing: [] };
  await mkdir(root, { recursive: true });

  for (const directory of ["metrics", "tables", "dashboards", "playbooks"]) {
    await mkdir(join(root, directory), { recursive: true });
  }

  await writeIfMissing(
    join(root, "index.md"),
    [
      "# Open Knowledge Bundle",
      "",
      "This bundle records curated knowledge about this project in the Open Knowledge Format (OKF).",
      "",
      "## Contents",
      "",
      "- [Metrics](/metrics/)",
      "- [Tables](/tables/)",
      "- [Dashboards](/dashboards/)",
      "- [Playbooks](/playbooks/)",
      "- [Questions for maintainers](/log.md#questions-for-maintainers)",
      "",
    ].join("\n"),
    report,
  );
  await writeIfMissing(
    join(root, "log.md"),
    [
      "# Bundle Log",
      "",
      "## Questions for maintainers",
      "",
      "Add facts that could not be verified from the available sources here. Do not guess.",
      "",
      "## Updates",
      "",
    ].join("\n"),
    report,
  );

  return report;
}

async function writeIfMissing(path: string, content: string, report: InitReport): Promise<void> {
  try {
    await writeFile(path, content, { encoding: "utf8", flag: "wx" });
    report.created.push(relative(report.bundlePath, path) || basename(path));
  } catch (error: unknown) {
    if (isAlreadyExists(error)) {
      report.existing.push(relative(report.bundlePath, path) || basename(path));
      return;
    }
    throw error;
  }
}

export async function validateBundle(
  bundlePath: string,
  profile: ValidationProfile = "catalog",
): Promise<ValidationReport> {
  const root = resolve(bundlePath);
  const report: ValidationReport = {
    bundlePath: root,
    profile,
    filesChecked: 0,
    conceptFiles: 0,
    errors: [],
    warnings: [],
  };

  if (!(await exists(root))) {
    report.errors.push({ path: ".", message: "Bundle directory does not exist." });
    return report;
  }

  const markdownFiles = await findMarkdownFiles(root);
  const knownLinks = new Set(markdownFiles.map((file) => `/${relative(root, file).split(sep).join("/")}`));

  for (const file of markdownFiles) {
    const bundleRelativePath = relative(root, file).split(sep).join("/");
    report.filesChecked += 1;
    const content = await readFile(file, "utf8");

    if (!RESERVED_FILENAMES.has(basename(file))) {
      report.conceptFiles += 1;
      validateConcept(content, bundleRelativePath, profile, report);
    }
    validateBundleLinks(content, bundleRelativePath, knownLinks, report);
  }

  if (!markdownFiles.some((file) => relative(root, file) === "index.md")) {
    report.warnings.push({ path: ".", message: "No root index.md found; it is recommended for progressive disclosure." });
  }

  return report;
}

function validateConcept(
  content: string,
  path: string,
  profile: ValidationProfile,
  report: ValidationReport,
): void {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/);
  if (!match) {
    report.errors.push({ path, message: "Missing YAML frontmatter." });
    return;
  }

  const document = parseDocument(match[1]);
  if (document.errors.length > 0 || !document.contents || typeof document.toJSON() !== "object") {
    report.errors.push({ path, message: "Frontmatter is not parseable YAML mapping." });
    return;
  }

  const frontmatter = document.toJSON() as Record<string, unknown>;
  if (!nonEmptyString(frontmatter.type)) {
    report.errors.push({ path, message: 'Frontmatter needs a non-empty "type".' });
  }

  if (profile === "catalog") {
    for (const field of REQUIRED_CATALOG_FIELDS) {
      if (field === "tags") {
        if (!Array.isArray(frontmatter.tags) || frontmatter.tags.some((tag) => !nonEmptyString(tag))) {
          report.errors.push({ path, message: '"tags" must be an array of strings.' });
        }
      } else if (!nonEmptyString(frontmatter[field])) {
        report.errors.push({ path, message: `Frontmatter needs a non-empty "${field}".` });
      }
    }

    if (nonEmptyString(frontmatter.timestamp) && !isIsoUtcTimestamp(frontmatter.timestamp)) {
      report.errors.push({ path, message: '"timestamp" must be an ISO 8601 UTC timestamp ending in Z.' });
    }
  }
}

function validateBundleLinks(
  content: string,
  path: string,
  knownLinks: Set<string>,
  report: ValidationReport,
): void {
  for (const match of content.matchAll(MARKDOWN_LINK)) {
    const target = match[1];
    if (target.endsWith("/")) continue;
    if (!knownLinks.has(target)) {
      report.warnings.push({ path, message: `Bundle-relative link does not resolve: ${target}` });
    }
  }
}

export async function inspectProject(rootPath: string, maxFiles = 500): Promise<InspectionReport> {
  const root = resolve(rootPath);
  const candidates: Array<{ category: string; path: string }> = [];
  let scannedFiles = 0;
  let truncated = false;

  async function visit(directory: string): Promise<void> {
    if (truncated) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (truncated) return;
      const fullPath = join(directory, entry.name);
      const relativePath = relative(root, fullPath).split(sep).join("/");
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) await visit(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      scannedFiles += 1;
      if (scannedFiles > maxFiles) {
        truncated = true;
        return;
      }

      const category = classifyCandidate(relativePath);
      if (category) candidates.push({ category, path: relativePath });
    }
  }

  await visit(root);
  return { rootPath: root, scannedFiles: Math.min(scannedFiles, maxFiles), truncated, candidates };
}

function classifyCandidate(relativePath: string): string | undefined {
  const parts = relativePath.toLowerCase().split("/");
  const name = parts.at(-1) ?? "";
  const extension = extname(name);
  if (parts.some((part) => SOURCE_DIRECTORIES.has(part))) return "source directory";
  if (SOURCE_EXTENSIONS.has(extension)) return "data or schema artifact";
  if (/dashboard|lookml|metabase|superset|tableau/.test(name)) return "dashboard artifact";
  if (/readme|product|analytics|metric|revenue|churn|subscription/.test(name)) return "documentation candidate";
  return undefined;
}

export function formatValidationReport(report: ValidationReport): string {
  const lines = [
    `OKF ${report.profile} validation: ${report.errors.length === 0 ? "passed" : "failed"}`,
    `Checked ${report.filesChecked} Markdown file(s), including ${report.conceptFiles} concept file(s).`,
  ];
  for (const issue of report.errors) lines.push(`ERROR ${issue.path}: ${issue.message}`);
  for (const issue of report.warnings) lines.push(`WARN ${issue.path}: ${issue.message}`);
  return lines.join("\n");
}

export function formatInspectionReport(report: InspectionReport): string {
  const lines = [
    `Inspected ${report.scannedFiles} file(s) under ${report.rootPath}.`,
    `Found ${report.candidates.length} likely knowledge source(s).`,
  ];
  for (const candidate of report.candidates) lines.push(`- [${candidate.category}] ${candidate.path}`);
  if (report.truncated) lines.push("Scan stopped at the configured file limit; inspect a narrower path if needed.");
  return lines.join("\n");
}

function findMarkdownFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) await visit(fullPath);
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
        files.push(fullPath);
      }
    }
  };
  return visit(root).then(() => files.sort());
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isIsoUtcTimestamp(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function isAlreadyExists(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST";
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function isPathWithin(path: string, parent: string): boolean {
  const child = resolve(path);
  const root = resolve(parent);
  return child === root || child.startsWith(`${root}${sep}`);
}

export function summarizeInit(report: InitReport): string {
  const created = report.created.length === 0 ? "no new files" : `created ${report.created.join(", ")}`;
  const existing = report.existing.length === 0 ? "" : `; kept existing ${report.existing.join(", ")}`;
  return `Initialized ${report.bundlePath}: ${created}${existing}.`;
}

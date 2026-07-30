import { execFile } from "node:child_process";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { parseDocument } from "yaml";

const execFileAsync = promisify(execFile);
const MAX_GIT_BUFFER = 16 * 1024 * 1024;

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

export type FileStatus = "modified" | "added" | "deleted" | "renamed" | "type-changed" | "untracked";

export interface ChangedFile {
  path: string;
  status: FileStatus;
  fromPath?: string;
}

export interface DiffOptions {
  base?: string;
  includeUntracked?: boolean;
  path?: string;
}

export interface DiffReport {
  rootPath: string;
  base: string;
  includeUntracked: boolean;
  scope: string;
  changedFiles: ChangedFile[];
  notARepository: boolean;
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

export async function diffSources(cwd: string, options: DiffOptions = {}): Promise<DiffReport> {
  const base = options.base?.trim() || "HEAD";
  const includeUntracked = options.includeUntracked !== false;
  const scope = options.path?.trim() || ".";
  const report: DiffReport = {
    rootPath: resolve(cwd),
    base,
    includeUntracked,
    scope,
    changedFiles: [],
    notARepository: false,
  };

  if (!(await isGitRepository(cwd))) {
    report.notARepository = true;
    return report;
  }

  const diffArgs = ["diff", "--name-status", "-z", base];
  if (scope !== ".") diffArgs.push("--", scope);
  const diffResult = await runGit(cwd, diffArgs);
  parseDiff(diffResult.stdout, report);

  if (includeUntracked) {
    const lsArgs = ["ls-files", "--others", "--exclude-standard", "-z"];
    if (scope !== ".") lsArgs.push("--", scope);
    const lsResult = await runGit(cwd, lsArgs);
    parseUntracked(lsResult.stdout, report);
  }

  report.changedFiles.sort((a, b) => a.path.localeCompare(b.path));
  return report;
}

function parseDiff(raw: string, report: DiffReport): void {
  if (!raw) return;
  let position = 0;
  while (position < raw.length) {
    const statusEnd = raw.indexOf("\0", position);
    if (statusEnd < 0) break;
    const header = raw.slice(position, statusEnd);
    position = statusEnd + 1;
    if (!header) break;

    const status = header[0];
    if (status === "R" || status === "C") {
      // Format: "R100" or "C100" then NUL, then source path, NUL, then destination path, NUL.
      const fromEnd = raw.indexOf("\0", position);
      if (fromEnd < 0) break;
      const fromPath = raw.slice(position, fromEnd);
      position = fromEnd + 1;
      const toEnd = raw.indexOf("\0", position);
      if (toEnd < 0) break;
      const toPath = raw.slice(position, toEnd);
      position = toEnd + 1;
      report.changedFiles.push({
        path: toPath,
        status: status === "R" ? "renamed" : "modified",
        fromPath,
      });
      continue;
    }

    const pathEnd = raw.indexOf("\0", position);
    if (pathEnd < 0) break;
    const filePath = raw.slice(position, pathEnd);
    position = pathEnd + 1;
    report.changedFiles.push({ path: filePath, status: mapStatus(status) });
  }
}

function parseUntracked(raw: string, report: DiffReport): void {
  if (!raw) return;
  for (const part of raw.split("\0")) {
    if (part) report.changedFiles.push({ path: part, status: "untracked" });
  }
}

function mapStatus(code: string): FileStatus {
  switch (code) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "M":
      return "modified";
    case "T":
      return "type-changed";
    case "R":
      return "renamed";
    case "C":
      return "added";
    default:
      return "modified";
  }
}

async function isGitRepository(cwd: string): Promise<boolean> {
  try {
    const { stdout } = await runGit(cwd, ["rev-parse", "--is-inside-work-tree"]);
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

interface GitRunResult {
  stdout: string;
  stderr: string;
}

function runGit(cwd: string, args: string[]): Promise<GitRunResult> {
  return execFileAsync("git", args, {
    cwd: resolve(cwd),
    maxBuffer: MAX_GIT_BUFFER,
    encoding: "utf8",
  }) as Promise<GitRunResult>;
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

export function formatDiffReport(report: DiffReport): string {
  if (report.notARepository) {
    return `Not a git repository: ${report.rootPath}. Initialise git (or run from inside one) to use okf-diff.`;
  }

  const scopePart = report.scope === "." ? "working tree" : `scope ${report.scope}`;
  const lines = [
    `git diff vs ${report.base} (${scopePart}${report.includeUntracked ? ", includes untracked" : ""}) at ${report.rootPath}.`,
    `Found ${report.changedFiles.length} changed file(s).`,
  ];

  for (const entry of report.changedFiles) {
    if (entry.status === "renamed" && entry.fromPath) {
      lines.push(`- renamed    ${entry.fromPath} -> ${entry.path}`);
    } else {
      lines.push(`- ${entry.status.padEnd(10)} ${entry.path}`);
    }
  }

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

export interface CaptureOptions {
  title?: string;
  summary: string;
  decisions?: string[];
  changes?: string[];
  questions?: string[];
}

export interface CaptureReport {
  date: string;
  file: string;
  created: boolean;
  validation: ValidationReport;
}

function oneLine(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function requiredText(value: string, field: string): string {
  const normalized = oneLine(value);
  if (!normalized) throw new Error(`OKF session capture requires a non-empty ${field}`);
  return normalized;
}

function cleanItems(items: string[] | undefined): string[] {
  return (items ?? []).map(oneLine).filter((item) => item.length > 0);
}

function renderCaptureEntry(options: CaptureOptions, timestamp: string): string {
  const title = oneLine(options.title ?? "Session capture") || "Session capture";
  const summary = requiredText(options.summary, "summary");
  const decisions = cleanItems(options.decisions);
  const changes = cleanItems(options.changes);
  const questions = cleanItems(options.questions);
  const lines = [`* **Session: ${title}** (${timestamp})`, `  * **Summary**: ${summary}`];

  for (const [label, items] of [
    ["Decisions", decisions],
    ["Changes", changes],
    ["Open questions", questions],
  ] as const) {
    if (items.length === 0) continue;
    lines.push(`  * **${label}**:`);
    lines.push(...items.map((item) => `    * ${item}`));
  }

  return lines.join("\n");
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

function dateHeading(line: string): string | undefined {
  const match = /^## (\d{4}-\d{2}-\d{2})\s*$/.exec(line);
  return match?.[1];
}

function insertCaptureEntry(existing: string, date: string, entry: string): string {
  const normalized = existing.replace(/\r\n/g, "\n").trimEnd();
  if (!normalized) {
    return `# Bundle Update Log\n\n## ${date}\n\n${entry}\n`;
  }

  const lines = normalized.split("\n");
  const currentIndex = lines.findIndex((line) => dateHeading(line) === date);
  if (currentIndex >= 0) {
    let insertAt = currentIndex + 1;
    while (insertAt < lines.length && lines[insertAt]?.trim() === "") insertAt += 1;
    lines.splice(insertAt, 0, ...entry.split("\n"), "");
    return `${lines.join("\n")}\n`;
  }

  const olderHeadingIndex = lines.findIndex((line) => {
    const headingDate = dateHeading(line);
    return headingDate !== undefined && headingDate < date;
  });
  if (olderHeadingIndex >= 0) {
    lines.splice(olderHeadingIndex, 0, `## ${date}`, "", ...entry.split("\n"), "");
    return `${lines.join("\n")}\n`;
  }

  return `${normalized}\n\n## ${date}\n\n${entry}\n`;
}

export async function captureSession(
  bundleRoot: string,
  options: CaptureOptions,
  now: Date = new Date(),
): Promise<CaptureReport> {
  if (Number.isNaN(now.getTime())) {
    throw new Error("OKF session capture requires a valid timestamp");
  }
  const root = resolve(bundleRoot);
  const timestamp = now.toISOString();
  const date = timestamp.slice(0, 10);
  const file = resolve(root, "log.md");
  let existing = "";
  let created = false;

  await mkdir(root, { recursive: true });
  try {
    existing = await readFile(file, "utf8");
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    created = true;
  }

  const entry = renderCaptureEntry(options, timestamp);
  await writeFile(file, insertCaptureEntry(existing, date, entry), "utf8");
  const validation = await validateBundle(root);
  return { date, file, created, validation };
}

export function formatCaptureReport(report: CaptureReport): string {
  return [
    `Captured session to ${report.file} (${report.date}).`,
    formatValidationReport(report.validation),
  ].join("\n");
}

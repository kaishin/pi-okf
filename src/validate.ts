import { access, readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { isNonEmptyString, parseFrontmatter } from "./frontmatter.js";
import { findMarkdownFiles, toBundlePath } from "./fs-walk.js";
import { KNOWN_FRONTMATTER_KEYS, RESERVED_FILENAMES } from "./spec.js";

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  severity: IssueSeverity;
  path: string;
  /** 1-based line when known */
  line?: number;
  rule: string;
  message: string;
}

export interface ValidateOptions {
  /** Fail on missing frontmatter (default: soft warn per Google sample practice). */
  strict?: boolean;
  /** Treat warnings as hard failures (exit 1). */
  failOnWarnings?: boolean;
}

export interface ValidationReport {
  bundlePath: string;
  ok: boolean;
  filesChecked: number;
  conceptFiles: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  strict: boolean;
}

const INDEX_BULLET =
  /^\s*[-*]\s+\[([^\]]+)\]\(([^)]+)\)\s*(?:[-–—:]\s*(.+))?$/;
const MARKDOWN_LINK = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export async function validateBundle(
  bundlePath: string,
  options: ValidateOptions = {},
): Promise<ValidationReport> {
  const root = resolve(bundlePath);
  const strict = options.strict === true;
  const report: ValidationReport = {
    bundlePath: root,
    ok: true,
    filesChecked: 0,
    conceptFiles: 0,
    errors: [],
    warnings: [],
    strict,
  };

  if (!(await pathExists(root))) {
    pushError(report, {
      path: ".",
      rule: "bundle",
      message: "Bundle directory does not exist.",
    });
    report.ok = false;
    return report;
  }

  const markdownFiles = await findMarkdownFiles(root);
  const knownRelPaths = new Set(markdownFiles.map((f) => toBundlePath(root, f)));

  let hasRootIndex = false;

  for (const file of markdownFiles) {
    const rel = toBundlePath(root, file);
    const name = basename(file);
    report.filesChecked += 1;
    const content = await readFile(file, "utf8");

    if (rel === "index.md") hasRootIndex = true;

    if (RESERVED_FILENAMES.has(name)) {
      if (name === "index.md") {
        validateIndexMd(content, rel, report);
      }
      // log.md: no required body sections (§7) — presence alone is fine
      continue;
    }

    report.conceptFiles += 1;
    validateConceptFile(content, rel, strict, report);
    checkBrokenLinks(content, rel, knownRelPaths, report);
  }

  if (!hasRootIndex) {
    pushWarning(report, {
      path: ".",
      rule: "§9",
      message:
        "Missing root index.md (optional per §9 — consumers MUST NOT reject for this).",
    });
  }

  report.ok = report.errors.length === 0;
  return report;
}

function validateConceptFile(
  content: string,
  path: string,
  strict: boolean,
  report: ValidationReport,
): void {
  const parsed = parseFrontmatter(content);

  if (!parsed.ok) {
    // §2.2 item 1 — unparseable frontmatter is a hard error
    pushError(report, {
      path,
      line: parsed.line,
      rule: "§2.2 item 1",
      message: parsed.error,
    });
    return;
  }

  if (!parsed.hasFrontmatter) {
    // Google samples often ship plain markdown. Default: soft warn. --strict: hard fail.
    const issue = {
      path,
      line: 1,
      rule: "§2.2 item 1",
      message:
        "Missing YAML frontmatter block (every non-reserved .md SHOULD have frontmatter).",
    };
    if (strict) pushError(report, issue);
    else pushWarning(report, { ...issue, rule: "§9 / §2.2 item 1" });
    return;
  }

  if (!isNonEmptyString(parsed.data.type)) {
    // §2.2 item 2
    pushError(report, {
      path,
      line: parsed.startLine + 1,
      rule: "§2.2 item 2",
      message: 'Frontmatter must contain a non-empty "type" field.',
    });
  }

  // Soft: unknown keys (§9 MUST NOT reject)
  for (const key of Object.keys(parsed.data)) {
    if (!KNOWN_FRONTMATTER_KEYS.has(key)) {
      pushWarning(report, {
        path,
        line: parsed.startLine + 1,
        rule: "§9",
        message: `Unknown frontmatter key "${key}" (allowed; consumers MUST NOT reject).`,
      });
    }
  }

  // Soft: unknown type values are fine (§9)
  // Soft: optional fields missing — no error

  if (parsed.data.tags !== undefined && !Array.isArray(parsed.data.tags)) {
    pushWarning(report, {
      path,
      line: parsed.startLine + 1,
      rule: "§9",
      message: 'Conventional field "tags" SHOULD be a YAML list of strings.',
    });
  }
}

/**
 * §6: index.md contains no frontmatter. Body is one or more sections grouping
 * concepts under headings, with bullet items:
 *   * [Title](relative-url) - short description
 */
function validateIndexMd(
  content: string,
  path: string,
  report: ValidationReport,
): void {
  const parsed = parseFrontmatter(content);

  if (parsed.ok && parsed.hasFrontmatter) {
    pushError(report, {
      path,
      line: parsed.startLine,
      rule: "§6",
      message:
        "index.md must not contain YAML frontmatter (reserved file structure).",
    });
  } else if (!parsed.ok && parsed.hasFrontmatter) {
    // Looks like frontmatter but broken — still a §6 violation if opened with ---
    if (content.trimStart().startsWith("---")) {
      pushError(report, {
        path,
        line: parsed.line ?? 1,
        rule: "§6",
        message:
          "index.md must not contain YAML frontmatter (reserved file structure).",
      });
    }
  }

  const body = parsed.ok ? parsed.content : content;
  const lines = body.split(/\r?\n/);
  let bulletCount = 0;
  let headingCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (/^\s*#{1,6}\s+\S/.test(line)) {
      headingCount += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      bulletCount += 1;
      if (!INDEX_BULLET.test(line)) {
        pushWarning(report, {
          path,
          line: lineNo,
          rule: "§6",
          message:
            "index.md bullet SHOULD match `* [Title](relative-url) - short description`.",
        });
      }
    }
  }

  if (bulletCount === 0 && body.trim().length > 0) {
    pushWarning(report, {
      path,
      rule: "§6",
      message:
        "index.md SHOULD list directory contents as markdown link bullets for progressive disclosure.",
    });
  }

  if (headingCount === 0 && bulletCount > 0) {
    // sections optional if flat list present
  }
}

function checkBrokenLinks(
  content: string,
  path: string,
  knownRelPaths: Set<string>,
  report: ValidationReport,
): void {
  // Reset lastIndex for global regex
  MARKDOWN_LINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_LINK.exec(content)) !== null) {
    const target = match[2];
    if (
      !target ||
      target.startsWith("http://") ||
      target.startsWith("https://") ||
      target.startsWith("mailto:") ||
      target.startsWith("#") ||
      target.startsWith("data:")
    ) {
      continue;
    }

    // Strip optional leading ./ and anchors
    let rel = target.split("#")[0].split("?")[0];
    if (!rel || rel.endsWith("/")) continue;
    rel = rel.replace(/^\.\//, "");
    if (rel.startsWith("/")) rel = rel.slice(1);

    // Resolve relative to file directory
    const fromDir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const resolved = normalizeRel(
      fromDir ? `${fromDir}/${rel}` : rel,
    );

    if (!knownRelPaths.has(resolved) && !knownRelPaths.has(`${resolved}.md`)) {
      pushWarning(report, {
        path,
        rule: "§9",
        message: `Broken cross-link (soft): ${target} → ${resolved} (consumers MUST NOT reject).`,
      });
    }
  }
}

function normalizeRel(p: string): string {
  const parts: string[] = [];
  for (const part of p.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

function pushError(
  report: ValidationReport,
  issue: Omit<ValidationIssue, "severity">,
): void {
  report.errors.push({ ...issue, severity: "error" });
}

function pushWarning(
  report: ValidationReport,
  issue: Omit<ValidationIssue, "severity">,
): void {
  report.warnings.push({ ...issue, severity: "warning" });
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Exit code: 0 clean, 1 hard error, 2 soft warnings only. */
export function exitCodeFor(
  report: ValidationReport,
  options: ValidateOptions = {},
): number {
  if (report.errors.length > 0) return 1;
  if (options.failOnWarnings && report.warnings.length > 0) return 1;
  if (report.warnings.length > 0) return 2;
  return 0;
}

export function formatValidationReport(
  report: ValidationReport,
  json = false,
): string {
  if (json) {
    return JSON.stringify(
      {
        ok: report.ok,
        bundlePath: report.bundlePath,
        filesChecked: report.filesChecked,
        conceptFiles: report.conceptFiles,
        strict: report.strict,
        errors: report.errors,
        warnings: report.warnings,
        exitHint: exitCodeFor(report),
      },
      null,
      2,
    );
  }

  const lines: string[] = [];
  if (report.errors.length === 0 && report.warnings.length === 0) {
    lines.push("OK");
    lines.push(
      `Checked ${report.filesChecked} Markdown file(s), ${report.conceptFiles} concept file(s).`,
    );
    return lines.join("\n");
  }

  lines.push(
    report.errors.length === 0
      ? "OKF validation: warnings only"
      : "OKF validation: failed",
  );
  lines.push(
    `Checked ${report.filesChecked} Markdown file(s), ${report.conceptFiles} concept file(s).`,
  );

  for (const e of report.errors) {
    const loc = e.line !== undefined ? `${e.path}:${e.line}` : e.path;
    lines.push(`ERROR ${loc}: ${e.message} [${e.rule}]`);
  }
  for (const w of report.warnings) {
    const loc = w.line !== undefined ? `${w.path}:${w.line}` : w.path;
    lines.push(`WARN  ${loc}: ${w.message} [${w.rule}]`);
  }

  return lines.join("\n");
}

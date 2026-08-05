import { access } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  captureSession,
  diffSources,
  formatCaptureReport,
  formatDiffReport,
  formatInspectionReport,
  formatValidationReport,
  initializeBundle,
  inspectProject,
  resolveFromCwd,
  summarizeInit,
  validateBundle,
  type ValidationProfile,
} from "./core.ts";

const OKF_PROMPT_PATTERN = /(?:\bOKF\b|open knowledge format|\bokf\/)/i;

export default function okfExtension(pi: ExtensionAPI): void {
  pi.registerCommand("okf-init", {
    description: "Create an evidence-backed OKF bundle",
    handler: async (args, ctx) => {
      await ctx.sendUserMessage(initPrompt(args.trim()));
    },
  });

  pi.registerCommand("okf-update", {
    description: "Update OKF bundle from repo, git diff, or session (args: [session|diff])",
    handler: async (args, ctx) => {
      const { mode, rest } = parseUpdateArgs(args);
      await ctx.sendUserMessage(updatePrompt(mode, rest));
    },
  });

  pi.registerCommand("okf-validate", {
    description: "Validate an OKF bundle; use `core` for spec-minimum validation",
    handler: async (args, ctx) => {
      const [path = "okf", requestedProfile] = splitArguments(args);
      const profile = validationProfile(requestedProfile);
      const report = await validateBundle(resolveFromCwd(ctx.cwd, path), profile);
      ctx.ui.notify(formatValidationReport(report), report.errors.length === 0 ? "info" : "error");
    },
  });

  pi.registerCommand("okf-inspect", {
    description: "List likely product, schema, analytics, and dashboard source files",
    handler: async (args, ctx) => {
      const sourcePath = resolveFromCwd(ctx.cwd, firstArgument(args) ?? ".");
      const report = await inspectProject(sourcePath);
      ctx.ui.notify(formatInspectionReport(report), "info");
    },
  });

  pi.registerCommand("okf-compact", {
    description: "Compact OKF logs, or the whole bundle with `all` (args: [all] [aggressiveness])",
    handler: async (args, ctx) => {
      const { scope, aggressiveness, rest } = parseCompactArgs(args);
      await ctx.sendUserMessage(compactPrompt(scope, aggressiveness, rest));
    },
  });

  pi.registerTool({
    name: "okf_inspect",
    label: "Inspect OKF Sources",
    description: "Read-only inventory of likely product docs, schemas, analytics, and dashboard sources before authoring an OKF bundle.",
    promptSnippet: "Inspect likely project knowledge sources before authoring an OKF bundle",
    promptGuidelines: [
      "Use okf_inspect before authoring or updating an OKF bundle, then verify facts from the reported source files rather than inventing content.",
    ],
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Project directory to inspect, relative to the current working directory." })),
      maxFiles: Type.Optional(Type.Integer({ minimum: 1, maximum: 5000, description: "Maximum files to scan; defaults to 500." })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const report = await inspectProject(resolveFromCwd(ctx.cwd, params.path ?? "."), params.maxFiles ?? 500);
      return { content: [{ type: "text", text: formatInspectionReport(report) }], details: report };
    },
  });

  pi.registerTool({
    name: "okf_diff",
    label: "Git Diff Changed Sources",
    description: "List files changed since a git ref (default HEAD) so OKF bundle authoring can be scoped to uncommitted work.",
    promptSnippet: "List changed files relative to a git ref",
    promptGuidelines: [
      "Use okf_diff when /okf-update diff runs, or to scope an OKF authoring pass to recently changed files. Pass base='origin/main' (or another ref) for a wider window.",
    ],
    parameters: Type.Object({
      base: Type.Optional(Type.String({ description: "Git ref to diff against. Defaults to HEAD (uncommitted changes). Use origin/main, a SHA, or a tag for a wider window." })),
      path: Type.Optional(Type.String({ description: "Subdirectory to scope the diff to, relative to the current working directory." })),
      includeUntracked: Type.Optional(Type.Boolean({ description: "Include files not yet tracked by git. Defaults to true." })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const report = await diffSources(ctx.cwd, {
        base: params.base,
        path: params.path,
        includeUntracked: params.includeUntracked,
      });
      return { content: [{ type: "text", text: formatDiffReport(report) }], details: report };
    },
  });

  pi.registerTool({
    name: "okf_init",
    label: "Initialize OKF Bundle",
    description: "Create missing OKF reserved files and standard category directories without overwriting existing files.",
    promptSnippet: "Safely create an empty OKF bundle skeleton",
    promptGuidelines: [
      "Use okf_init only to create missing bundle scaffolding; it never authorizes inventing concept content or overwriting existing files.",
    ],
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Bundle directory, relative to the current working directory. Defaults to okf." })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const bundlePath = resolveFromCwd(ctx.cwd, params.path ?? "okf");
      const report = await withFileMutationQueue(join(bundlePath, "index.md"), () => initializeBundle(bundlePath));
      return { content: [{ type: "text", text: summarizeInit(report) }], details: report };
    },
  });

  pi.registerTool({
    name: "okf_validate",
    label: "Validate OKF Bundle",
    description: "Validate an OKF bundle's Markdown, frontmatter, and bundle-relative links. Catalog profile also requires common metadata fields.",
    promptSnippet: "Validate an OKF bundle before reporting it complete",
    promptGuidelines: [
      "Use okf_validate after writing an OKF bundle. Use the default catalog profile when the bundle should include title, description, resource, tags, and timestamp metadata.",
    ],
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Bundle directory, relative to the current working directory. Defaults to okf." })),
      profile: Type.Optional(Type.String({ pattern: "^(core|catalog)$", description: "core checks OKF v0.1 minimums; catalog also requires common metadata fields." })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const profile = validationProfile(params.profile);
      const report = await validateBundle(resolveFromCwd(ctx.cwd, params.path ?? "okf"), profile);
      return {
        content: [{ type: "text", text: formatValidationReport(report) }],
        details: report,
      };
    },
  });

  pi.registerTool({
    name: "okf_capture",
    label: "Capture OKF Session",
    description: "Append durable decisions, changes, and open questions to the OKF bundle's log.md when they do not belong in a concept file.",
    promptSnippet: "Append a dated log entry when concepts are not the right place",
    promptGuidelines: [
      "Prefer updating concept files and indexes for durable product knowledge. Use okf_capture only for standing decisions, open questions, or history that should stay in log.md.",
      "Pass a short title, a one-line summary, and bullets for decisions, changes, and open questions. Do not include secrets or unsupported assumptions.",
    ],
    parameters: Type.Object({
      title: Type.Optional(Type.String({ description: "Short title for this session capture." })),
      summary: Type.String({ description: "Concise summary of the session's important outcome." }),
      decisions: Type.Optional(Type.Array(Type.String(), { description: "Decisions explicitly made during the session." })),
      changes: Type.Optional(Type.Array(Type.String(), { description: "Meaningful implementation or workflow changes from the session." })),
      questions: Type.Optional(Type.Array(Type.String(), { description: "Important unresolved questions or follow-ups." })),
      path: Type.Optional(Type.String({ description: "Bundle directory, relative to the current working directory. Defaults to okf." })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const bundlePath = resolveFromCwd(ctx.cwd, params.path ?? "okf");
      const report = await withFileMutationQueue(join(bundlePath, "log.md"), () =>
        captureSession(bundlePath, {
          title: params.title,
          summary: params.summary,
          decisions: params.decisions,
          changes: params.changes,
          questions: params.questions,
        }),
      );
      return {
        content: [{ type: "text", text: formatCaptureReport(report) }],
        details: report,
      };
    },
  });

  // Lightweight lifecycle hooks: advertise an existing bundle and give narrowly-scoped guidance only when relevant.
  pi.on("session_start", async (_event, ctx) => {
    const bundlePath = resolveFromCwd(ctx.cwd, "okf");
    if (await pathExists(bundlePath)) ctx.ui.setStatus("okf", "OKF bundle detected: /okf-validate");
  });

  pi.on("before_agent_start", (event) => {
    if (!OKF_PROMPT_PATTERN.test(event.prompt)) return;
    return {
      systemPrompt: `${event.systemPrompt}\n\nOKF workflow: inspect available product, schema, analytics, and dashboard sources first. Prefer concept files and indexes for durable knowledge; use log.md for history and open questions. Record unknown facts in /log.md under \"Questions for maintainers\"; never invent business rules, SQL, or dashboard behavior. Non-reserved concept files need YAML frontmatter and bundle-relative links. Validate before declaring the bundle complete.`,
    };
  });
}

const AUTHORING_RULES = `Follow the Open Knowledge Format v0.1 specification:

- Treat the configured bundle directory as the bundle root.
- Store each non-reserved concept as a UTF-8 Markdown file with YAML frontmatter. A non-empty \`type\` is required. Include \`title\`, \`description\`, \`tags\`, and an ISO 8601 UTC \`timestamp\` whenever the source supports them. Include \`resource\` only when a canonical URI is known; never invent one.
- Reserve \`index.md\` for progressive-disclosure listings and \`log.md\` for date-grouped history. They are not concept documents. Keep log dates newest first in \`YYYY-MM-DD\` form.
- Prefer bundle-relative links such as \`/tables/subscriptions.md\` between concepts.
- Use concise, structural Markdown. Explain what a concept means, where its source lives, how it is calculated or used, caveats, and related concepts when those facts are supported.
- Do not invent business rules, formulas, joins, schema details, ownership, dashboard behavior, or URLs. Record unresolved facts as dated \`**Question**\` entries in the nearest \`log.md\`.
- Preserve producer-defined frontmatter fields and supported existing knowledge when updating files.
- Run the \`okf_validate\` tool before finishing and resolve every conformance error. Broken links and missing recommended metadata are warnings, not reasons to fabricate content.`;

type UpdateMode = "repo" | "diff" | "session";

function parseUpdateArgs(args: string): { mode: UpdateMode; rest: string } {
  const tokens = splitArguments(args);
  const first = tokens[0];
  if (first === "session" || first === "diff") {
    return { mode: first, rest: tokens.slice(1).join(" ") };
  }
  return { mode: "repo", rest: args.trim() };
}

function initPrompt(guidance: string): string {
  return `Initialize an OKF bundle in \`okf/\` that captures the repository's most useful domain knowledge for humans and AI agents.

Before writing, inspect the repository broadly. Look for product and business documentation, application models, database schemas and migrations, analytics definitions, queries, dashboards, API contracts, runbooks, and configuration. Use focused searches and read authoritative sources; do not infer commercial semantics from names alone. Optionally run the \`okf_diff\` tool first to scope to recent changes, and \`okf_inspect\` / \`okf_init\` for source inventory and missing scaffolding.

Choose a hierarchy and concept types that fit the evidence. Do not force a SaaS-specific template, but prioritize core commercial and operational concepts such as metrics, tables, dashboards, APIs, and playbooks when they exist. Create useful \`index.md\` files and a root \`log.md\`.

${AUTHORING_RULES}

${guidance ? `Additional user guidance: ${guidance}\n\n` : ""}When finished, summarize every file created or changed, list unresolved questions, and report the final validator result.`;
}

function updateSourceBlock(mode: UpdateMode, rest: string): string {
  if (mode === "diff") {
    return `Source mode: **diff** (hard arg \`diff\`).

1. Run the \`okf_diff\` tool first. Optional next token is a git ref (default HEAD = uncommitted changes); further tokens are focus: ${rest || "(none)"}.
2. Read the changed files and their direct dependencies as evidence.
3. Update **concept files and indexes** for knowledge those changes support. Use \`log.md\` only for dated history, open questions, or decisions that do not belong in a concept.
4. Do not broaden into unrelated areas of the repo.`;
  }

  if (mode === "session") {
    return `Source mode: **session** (hard arg \`session\`).

1. Review this conversation and work completed in the worktree. Extract evidence-backed decisions, implementation facts, tradeoffs, constraints, meaningful changes, and unresolved questions.
2. Prefer writing or updating **concept files and indexes** when the session established durable product/domain knowledge. Session update is not log-only.
3. Use \`log.md\` (via \`okf_capture\` or direct edit) only for standing decisions, open questions, and history that should not live in a concept file.
4. Skip routine chatter, secrets, and unsupported assumptions. Focus: ${rest || "(none)"}.`;
  }

  return `Source mode: **repo** (no hard arg — full repository evidence).

1. Read the current bundle in \`okf/\` first.
2. Inspect authoritative sources (docs, models, schemas, analytics, APIs, runbooks, config). Do not infer commercial semantics from names alone.
3. Fix stale claims, missing concepts, broken relationships, and stale indexes with the smallest evidence-backed edits.
4. Write concepts and indexes first; use \`log.md\` for meaningful update history and open questions. Focus: ${rest || "(none)"}.`;
}

function updatePrompt(mode: UpdateMode, rest: string): string {
  return `Update the existing OKF bundle in \`okf/\`.

${updateSourceBlock(mode, rest)}

Always prefer concept files and indexes for durable knowledge. Logs are secondary.

${AUTHORING_RULES}

When finished, summarize every file created, changed, or removed, list unresolved questions, and report the final validator result.`;
}

type CompactScope = "logs" | "all";
type CompactAggressiveness = "conservative" | "balanced" | "aggressive";

const AGGRESSIVENESS_LEVELS = new Set(["conservative", "balanced", "aggressive"]);

function parseCompactArgs(args: string): {
  scope: CompactScope;
  aggressiveness: CompactAggressiveness;
  rest: string;
} {
  const tokens = splitArguments(args);
  let scope: CompactScope = "logs";
  if (tokens[0] === "all") {
    scope = "all";
    tokens.shift();
  }
  let aggressiveness: CompactAggressiveness = "balanced";
  if (tokens[0] && AGGRESSIVENESS_LEVELS.has(tokens[0])) {
    aggressiveness = tokens.shift() as CompactAggressiveness;
  }
  return { scope, aggressiveness, rest: tokens.join(" ") };
}

const LOG_COMPACT_STEPS = `For each \`log.md\`, and for each dated group and list entry, decide whether it still helps a future reader or agent:

- Keep decisions, constraints, tradeoffs, and their rationale; unresolved questions that remain open; pointers to sources of truth; and facts that concept documents do not already cover.
- Promote durable facts that belong in a concept document into the nearest concept file first, then remove them from the log.
- Drop entries that are superseded by newer entries, fully captured in concept documents, routine progress chatter, transient debugging details, or references to work that no longer exists.

Merge duplicate entries, keep dates newest first in \`YYYY-MM-DD\` form, and preserve the log's list formatting and any producer-defined frontmatter. Never delete an unresolved question that is still open, and never invent facts to replace removed ones. If entries were promoted into concept files, refresh the affected \`index.md\` links as needed.`;

function compactPrompt(scope: CompactScope, aggressiveness: CompactAggressiveness, guidance: string): string {
  const scopeBlock =
    scope === "all"
      ? `Scope: **all** (hard arg \`all\`) — compact the whole bundle.

Walk the **entire** bundle — concept files, \`index.md\` files, and \`log.md\` files — not just logs.

Concepts:

- Merge duplicate or near-duplicate concepts; keep one canonical file and retarget links.
- Remove concepts that are empty, fully superseded, or no longer supported by any evidence in the repo (only when clearly obsolete — when in doubt under \`conservative\`, keep).
- Tighten verbose prose: drop repetition and filler while preserving meaning, sources, formulas, caveats, and related links.
- Normalize frontmatter (required \`type\`; recommended \`title\`, \`description\`, \`tags\`, ISO 8601 UTC \`timestamp\`); never invent a \`resource\` URI.
- Do not invent business rules or facts. Prefer smallest evidence-backed edits.

Indexes:

- Rebuild or refresh every \`index.md\` so listings match remaining concepts.
- Drop dead links; keep progressive-disclosure structure useful for humans and agents.

Logs:

${LOG_COMPACT_STEPS}`
      : `Scope: **logs** (default) — compact only \`log.md\` files.

Read every \`log.md\` in the bundle.

${LOG_COMPACT_STEPS}`;

  return `Compact the OKF bundle at \`okf/\`.

${scopeBlock}

Apply the \`${aggressiveness}\` aggressiveness level:

- \`conservative\`: remove only what is clearly superseded, duplicated, or fully captured elsewhere. When in doubt, keep.
- \`balanced\`: also drop chatter, transient details, redundant concept prose, and obvious duplicates, while keeping decisions, rationale, constraints, and open questions.
- \`aggressive\`: keep only what is still directly useful. Collapse older log groups into brief summaries; drop resolved questions and historical context; merge or remove low-value concepts; tighten indexes to the essentials.

${guidance ? `Additional focus or guidance: ${guidance}\n\n` : ""}When finished, run the \`okf_validate\` tool and report what was kept, merged, promoted, removed, and rewritten, plus the final validator result.`;
}

function splitArguments(args: string): string[] {
  return args.trim().split(/\s+/).filter(Boolean);
}

function firstArgument(args: string): string | undefined {
  return splitArguments(args)[0];
}

function validationProfile(value: string | undefined): ValidationProfile {
  return value === "core" ? "core" : "catalog";
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

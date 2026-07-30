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
    description: "Create a safe, empty OKF bundle skeleton (default: okf)",
    handler: async (args, ctx) => {
      const bundlePath = resolveFromCwd(ctx.cwd, firstArgument(args) ?? "okf");
      const report = await withFileMutationQueue(join(bundlePath, "index.md"), () => initializeBundle(bundlePath));
      ctx.ui.notify(summarizeInit(report), "info");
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

  pi.registerCommand("okf-diff", {
    description: "Show files changed since a git ref (default HEAD) — useful for scoping OKF bundle authoring to uncommitted work",
    handler: async (args, ctx) => {
      const report = await diffSources(ctx.cwd, { path: firstArgument(args) ?? "." });
      ctx.ui.notify(formatDiffReport(report), "info");
    },
  });

  pi.registerCommand("okf-capture", {
    description: "Capture the current session's decisions, changes, and open questions into the bundle's log.md",
    handler: async (args, ctx) => {
      const tokens = splitArguments(args);
      const bundleArg = tokens.shift() ?? "okf";
      const inlineSummary = tokens.join(" ").trim();
      const bundlePath = resolveFromCwd(ctx.cwd, bundleArg);
      const summary =
        inlineSummary ||
        `Session capture invoked from /okf-capture at ${new Date().toISOString()}. Add decisions, changes, and questions by calling the okf_capture tool.`;
      const report = await withFileMutationQueue(join(bundlePath, "log.md"), () =>
        captureSession(bundlePath, { summary }),
      );
      ctx.ui.notify(
        formatCaptureReport(report),
        report.validation.errors.length === 0 ? "info" : "error",
      );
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
      "Use okf_diff to scope an OKF authoring pass to recently changed files. Pass base='origin/main' (or another ref) when capturing knowledge from a wider range of changes.",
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
    description: "Capture the current session's decisions, changes, and open questions into the OKF bundle's log.md as a dated entry.",
    promptSnippet: "Capture the current session as a dated entry in the OKF bundle's log.md",
    promptGuidelines: [
      "Use okf_capture at the end of a meaningful session to record what was decided, what changed, and which questions remain open.",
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
      systemPrompt: `${event.systemPrompt}\n\nOKF workflow: inspect available product, schema, analytics, and dashboard sources first. Record unknown facts in /log.md under \"Questions for maintainers\"; never invent business rules, SQL, or dashboard behavior. Non-reserved concept files need YAML frontmatter and bundle-relative links. Validate before declaring the bundle complete.`,
    };
  });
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

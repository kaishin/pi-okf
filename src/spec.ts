import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export interface SpecInfo {
  name: string;
  version: string;
  specVersion: string;
  specSha: string;
  specUrl: string;
}

export function getSpecInfo(): SpecInfo {
  const pkg = require("../package.json") as {
    name: string;
    version: string;
    okf?: { specVersion?: string; specSha?: string; specUrl?: string };
  };

  return {
    name: pkg.name,
    version: pkg.version,
    specVersion: pkg.okf?.specVersion ?? "0.1-draft",
    specSha: pkg.okf?.specSha ?? "unknown",
    specUrl:
      pkg.okf?.specUrl ??
      "https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md",
  };
}

/** Reserved filenames (case-sensitive on case-sensitive filesystems). Spec §6 / §7. */
export const RESERVED_FILENAMES = new Set(["index.md", "log.md"]);

/** Soft-known conventional frontmatter keys (warn-never-fail for unknowns per §9). */
export const KNOWN_FRONTMATTER_KEYS = new Set([
  "type",
  "title",
  "description",
  "resource",
  "tags",
  "timestamp",
  "id",
  "name",
  "model",
  "thinking",
]);

export const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  ".next",
  "coverage",
  "vendor",
  ".okf-pack",
]);

---
name: okf
description: Create and maintain evidence-backed Open Knowledge Format (OKF) bundles.
---

# Open Knowledge Format bundles

Use this skill when creating, updating, or reviewing an OKF bundle.

1. When documenting an ongoing change, run `okf_diff` first. Its default `HEAD` comparison includes staged, unstaged, and untracked files; pass `base` (such as `origin/main`) to capture a wider window. Use the result to scope the inspection.
2. Run `okf_inspect` and then read the relevant source files. Look for product documentation, database/schema artifacts, analytics definitions, and dashboard configuration.
3. Run `okf_init` only to create missing scaffolding. It creates `index.md`, `log.md`, and the common category directories, but intentionally creates no business concepts.
4. Write one concise Markdown file per verified concept. Every non-reserved `.md` file requires YAML frontmatter. For catalog-style bundles, include `type`, `title`, `description`, `resource`, `tags`, and an ISO 8601 UTC `timestamp`.
5. Describe source location, calculation or use, caveats, and related concepts using bundle-relative links such as `/tables/subscriptions.md`.
6. Never invent business rules, SQL, metric definitions, data lineage, owners, or dashboard behavior. Add unavailable facts to `log.md` under **Questions for maintainers**.
7. Run `okf_validate` before saying the bundle is complete. Use its default `catalog` profile for the common metadata profile; use `core` only when checking the OKF v0.1 minimum requirement of a non-empty `type` field.
8. Before wrapping up a session with meaningful decisions, call `okf_capture` (or run `/okf-capture [bundle-path] [summary...]`) to append a dated entry — title, one-line summary, and bulleted lists for decisions, changes, and open questions — under `## YYYY-MM-DD` in `log.md`. The capture step keeps the log authoritative without duplicating what already lives in concept files.

`index.md` and `log.md` are reserved filenames. Keep the index useful for navigation and the log chronological and explicit about unresolved questions.

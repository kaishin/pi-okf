---
name: okf
description: Create and maintain evidence-backed Open Knowledge Format (OKF) bundles.
---

# Open Knowledge Format bundles

Use this skill when creating, updating, or reviewing an OKF bundle.

1. Run `okf_inspect` first and then read the relevant source files. Look for product documentation, database/schema artifacts, analytics definitions, and dashboard configuration.
2. Run `okf_init` only to create missing scaffolding. It creates `index.md`, `log.md`, and the common category directories, but intentionally creates no business concepts.
3. Write one concise Markdown file per verified concept. Every non-reserved `.md` file requires YAML frontmatter. For catalog-style bundles, include `type`, `title`, `description`, `resource`, `tags`, and an ISO 8601 UTC `timestamp`.
4. Describe source location, calculation or use, caveats, and related concepts using bundle-relative links such as `/tables/subscriptions.md`.
5. Never invent business rules, SQL, metric definitions, data lineage, owners, or dashboard behavior. Add unavailable facts to `log.md` under **Questions for maintainers**.
6. Run `okf_validate` before saying the bundle is complete. Use its default `catalog` profile for the common metadata profile; use `core` only when checking the OKF v0.1 minimum requirement of a non-empty `type` field.

`index.md` and `log.md` are reserved filenames. Keep the index useful for navigation and the log chronological and explicit about unresolved questions.

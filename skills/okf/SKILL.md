---
name: okf
description: Initialize, update, validate, and compact Open Knowledge Format (OKF) v0.1 bundles. Use when the user mentions OKF, knowledge bundles, okf/, knowledge catalog, or asks to document domain knowledge as Markdown with YAML frontmatter.
---

# Open Knowledge Format bundles

Use this skill for `/okf-init`, `/okf-update`, `/okf-compact`, `/okf-validate`, and direct `/skill:okf` requests. Command aliases append a short request after this skill block; treat that request as the workflow and arguments to run. For direct skill arguments, map a first token of `init`, `update`, `compact`, or `validate` to the corresponding workflow below.

## Authoring rules

1. Treat the configured bundle directory (default `okf/`) as the bundle root.
2. Before authoring or updating, run `okf_inspect` and read authoritative product docs, models, schemas, migrations, analytics, APIs, runbooks, and configuration relevant to the request.
3. Store each non-reserved concept as UTF-8 Markdown with YAML frontmatter and a non-empty `type`. Include `title`, `description`, `tags`, and an ISO 8601 UTC `timestamp` when supported. Include `resource` only when a canonical URI is known.
4. Reserve `index.md` for progressive-disclosure listings and `log.md` for date-grouped history. Keep log dates newest first in `YYYY-MM-DD` form.
5. Prefer concept files and indexes for durable knowledge. Use `log.md` only for history, standing decisions, and unresolved questions that do not belong in a concept.
6. Prefer bundle-relative links such as `/tables/subscriptions.md` between concepts.
7. Use concise structural Markdown. Explain meaning, authoritative sources, calculations or usage, caveats, and relationships only when evidence supports them.
8. Never invent business rules, formulas, joins, schema details, ownership, dashboard behavior, or URLs. Record unavailable facts as dated `**Question**` entries in the nearest `log.md`.
9. Preserve producer-defined frontmatter fields and supported existing knowledge when updating.
10. Run `okf_validate` before finishing. Resolve every conformance error; warnings are not permission to fabricate metadata.

## Workflows

### `/okf-init [guidance…]`

Create an evidence-backed bundle in `okf/` for humans and agents.

1. Inspect the repository broadly before writing.
2. Use `okf_init` only for missing scaffolding; it does not authorize invented concept content.
3. Choose a hierarchy and concept types that match the evidence rather than forcing a SaaS-specific structure.
4. Create useful indexes and a root log.
5. Finish with every created or changed file, unresolved questions, and validator results.

### `/okf-update [session|diff] [focus…]`

Read the existing bundle first, then select the source mode from the first exact argument:

| First argument | Source mode |
| --- | --- |
| none or any other text | **repo** — inspect the full repository and use remaining text as focus |
| `diff` | **diff** — run `okf_diff` first; the optional next token is a git ref and remaining text is focus |
| `session` | **session** — review the conversation and completed work; use remaining text as focus |

For **repo**, fix stale claims, missing concepts, broken relationships, and stale indexes with the smallest evidence-backed edits.

For **diff**, read changed files and their direct dependencies, update only knowledge those changes support, and do not broaden into unrelated areas.

For **session**, extract supported decisions, implementation facts, tradeoffs, constraints, meaningful changes, and open questions. Session mode is not log-only: update concepts and indexes whenever the session established durable knowledge.

Finish with every file created, changed, or removed, unresolved questions, and validator results.

### `/okf-compact [all] [conservative|balanced|aggressive] [guidance…]`

Default scope is **logs**. If the first exact argument is `all`, compact the entire bundle: concepts, indexes, and logs.

Aggressiveness defaults to `balanced`:

- `conservative`: remove only clearly superseded, duplicated, or fully captured material; keep when uncertain.
- `balanced`: also remove chatter, transient details, repetitive prose, and obvious duplicates while preserving decisions, rationale, constraints, and open questions.
- `aggressive`: retain only directly useful knowledge; collapse old history, remove resolved questions, merge low-value concepts, and tighten indexes.

For logs, preserve decisions, constraints, rationale, unresolved questions, and source pointers. Promote durable facts into concepts before removing them from logs. Drop superseded entries, routine progress, transient debugging details, and facts already captured in concepts. Never delete an unresolved question that remains open.

For whole-bundle compaction, also merge duplicate concepts, retarget links, remove clearly obsolete unsupported concepts, normalize supported metadata, and rebuild indexes.

Finish with what was kept, merged, promoted, removed, and rewritten, plus validator results.

### `/okf-validate [path] [core|catalog]`

Run `okf_validate`. Use `catalog` by default; use `core` only when the user explicitly requests spec-minimum validation.

## Tools

- `okf_inspect` — inventory likely repository knowledge sources before authoring.
- `okf_diff` — list changed files relative to a git ref.
- `okf_init` — create missing reserved files and standard directories without overwriting.
- `okf_validate` — deterministically validate Markdown, frontmatter, metadata, and links.
- `okf_capture` — append a dated log entry only when history or open questions are the correct target.

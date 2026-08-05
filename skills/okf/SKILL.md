---
name: okf
description: Initialize, update, validate, and compact Open Knowledge Format (OKF) v0.1 bundles. Use when the user mentions OKF, knowledge bundles, okf/, knowledge catalog, or asks to document domain knowledge as Markdown with YAML frontmatter.
---

# Open Knowledge Format bundles

Use this skill when creating, updating, or reviewing an OKF bundle.

1. When scoping to recent changes, run `okf_diff` (or `/okf-update diff`). Default `HEAD` includes staged, unstaged, and untracked files; pass `base` such as `origin/main` for a wider window.
2. Optionally run `okf_inspect` for a source inventory, then read the relevant files.
3. Run `okf_init` only to create missing scaffolding (empty skeleton). Prefer `/okf-init` for full evidence-backed authoring.
4. Write one concise Markdown file per verified concept under the bundle directory (default `okf/`). Every non-reserved `.md` file requires YAML frontmatter with a non-empty `type`. Prefer also `title`, `description`, `tags`, and an ISO 8601 UTC `timestamp`. Include `resource` only when a canonical URI is known.
5. Prefer **concept files and indexes** for durable knowledge. Use `log.md` for history, open questions, and decisions that do not belong in a concept — not as the primary capture target.
6. Never invent business rules, SQL, metric definitions, data lineage, owners, or dashboard behavior. Add unavailable facts to `log.md` under dated `**Question**` entries.
7. Run `okf_validate` before saying the bundle is complete.

## Commands

- `/okf-init` — inspect the repo and create an evidence-backed bundle
- `/okf-update [session|diff]` — update concepts/indexes from full repo (no arg), git diff, or this session
- `/okf-validate` — report conformance errors and quality warnings
- `/okf-compact [all]` — prune logs, or whole bundle with `all` (`conservative` | `balanced` | `aggressive`)
- `/okf-inspect` — inventory likely product/schema/analytics sources

### `/okf-update` hard args

| Args | Source |
| --- | --- |
| *(none)* or free-form focus | Full repository evidence |
| `diff [ref] [focus…]` | Git changes via `okf_diff` |
| `session [focus…]` | Conversation + work — concepts/indexes first, not log-only |

## Tools

- `okf_validate` — deterministic OKF v0.1 validation
- `okf_diff` — git changed-file inventory for scoping work
- `okf_capture` — append a dated log entry when log is the right place
- `okf_init` — safe empty bundle skeleton (no concepts)
- `okf_inspect` — read-only source inventory before authoring

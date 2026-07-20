# pi-okf

CLI for creating and validating [Open Knowledge Format (OKF) v0.1 Draft](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) bundles.

OKF is a directory of Markdown files with YAML frontmatter. There is no required manifest. Spec pinned in `package.json` → `okf.specSha`.

## Install

```bash
npm install
npm link   # optional: put `pi-okf` on PATH
# or run without linking:
npx tsx src/cli.ts <command>
```

Requires **Node ≥ 18**.

## Commands

```bash
pi-okf validate <bundle-path> [--strict] [--json] [--fail-on-warnings]
pi-okf init <bundle-name> [--dir <path>]
pi-okf index <bundle-path> [--write]
pi-okf pack <bundle-path> [--out <path>] [--no-okf]
pi-okf inspect <file.md> [--json]
pi-okf --spec-info [--json]
```

### `validate`

Walks the bundle tree and checks normative OKF rules:

| Severity | Rule | Behavior |
|---|---|---|
| **Hard** | §2.2 item 1 — frontmatter must be parseable YAML when present | error → exit 1 |
| **Hard** | §2.2 item 2 — non-empty `type` when frontmatter present | error → exit 1 |
| **Hard** | §6 — `index.md` must not have frontmatter | error → exit 1 |
| **Soft** | Missing frontmatter on plain docs | warn (use `--strict` to fail) |
| **Soft** | §9 — unknown `type`, unknown keys, broken links, missing `index.md` | warn only |

**§9 Conformance (normative for consumers):** this tool MUST NOT reject a bundle solely because of missing optional fields, unknown `type` values, unknown extra frontmatter keys, broken cross-links, or missing `index.md`. Those are warnings (exit 2), never hard failures.

Exit codes:

| Code | Meaning |
|---|---|
| `0` | Clean — no errors or warnings |
| `1` | Hard error |
| `2` | Soft warnings only |

### `init`

Scaffolds `index.md`, `log.md`, and an example `concept.md` with full frontmatter.

### `index`

Generates `index.md` content grouped by frontmatter `type`. Pass `--write` to overwrite files.

### `pack`

Zips the bundle to `<name>.okf` (or `.zip` with `--no-okf`). Uses system `zip` when available, otherwise `adm-zip`.

### `inspect`

Dumps frontmatter and structure for a single `.md` file.

## Examples

```bash
pi-okf validate examples/minimal-bundle/          # exit 0, prints OK
pi-okf validate examples/broken-bundle/           # exit 1, cites §2.2
pi-okf validate examples/soft-violation-bundle/   # exit 2, warnings only
pi-okf init my-bundle && pi-okf validate my-bundle/
pi-okf pack examples/minimal-bundle/ --out /tmp/minimal.okf
```

## Development

```bash
npm install
npm test          # vitest
npm run check     # tsc --noEmit
npm run build     # emit dist/
```

## Spec pin

| Field | Value |
|---|---|
| Version | 0.1 Draft |
| URL | https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md |
| SHA | `ee67a5ca27044ebe7c38385f5b6cffc2305a9c1a` (see `package.json` `okf.specSha`) |

```bash
pi-okf --spec-info
```

## Pi package (optional)

This repo also ships a [Pi](https://pi.dev) extension (`extensions/okf.ts`) and skill for agent workflows. The CLI is the primary interface and does not require Pi.

## License

MIT

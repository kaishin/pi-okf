# Bundle Log

## 2026-08-09

### Skill-backed authoring aliases

- **Decision** — Keep `/okf-init`, `/okf-update`, and `/okf-compact` as discoverable package aliases, but route them through Pi's built-in `/skill:okf` expansion instead of injecting generated user messages.
- **Change** — Added package prompt templates for alias discovery, moved the full authoring workflows into `skills/okf/SKILL.md`, and added an extension `input` transform that preserves command arguments.
- **Change** — Prepared package version 0.3.4 for the skill-backed invocation behavior.

### Pi command dispatch fix and npm release

- **Decision** — Prompt-producing extension commands dispatch through `pi.sendUserMessage`; ordinary command contexts are reserved for command-scoped facilities such as `cwd` and `ui`.
- **Change** — Corrected `/okf-init`, `/okf-update`, and `/okf-compact`, aligned the Pi harness with the runtime API, and added extension and test sources to TypeScript checking.
- **Change** — Released `pi-okf` 0.3.3 after discovering that 0.3.2 was already present in the npm registry and could not be overwritten.
- **Question** — Should release automation check npm for existing versions before selecting the next package version?
- **Question** — Should one release-validation script combine `validate`, `test:pi`, `build`, and `npm pack --dry-run`?

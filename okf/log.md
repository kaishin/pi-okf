# Bundle Update Log

## 2026-08-14

- **Session: OKF v0.2 port from opencode-okf**
  - **Summary**: Ported OKF v0.2 validation, `okf_spec`, `/okf-upgrade`, and `generated` provenance from opencode-okf 0.7.0.
  - **Changes**:
    - Replaced catalog/core profiles with a single v0.2 validator (provenance, lifecycle, Attested Computation).
    - Added `okf_spec` tool and skill-backed `/okf-upgrade`.
    - Init scaffolds root `okf_version: "0.2"` and `generated: { by, at }` on sample concepts.
  - **Open questions**:
    - Should the CLI pin a SPEC.md SHA again once Google tags a stable 0.2 commit?

## 2026-08-09

- **Decision** — Keep `/okf-init`, `/okf-update`, and `/okf-compact` as discoverable package aliases, but route them through Pi's built-in `/skill:okf` expansion instead of injecting generated user messages.
- **Change** — Added package prompt templates for alias discovery, moved the full authoring workflows into `skills/okf/SKILL.md`, and added an extension `input` transform that preserves command arguments.
- **Change** — Prepared package version 0.3.4 for the skill-backed invocation behavior.
- **Decision** — Prompt-producing extension commands dispatch through `pi.sendUserMessage`; ordinary command contexts are reserved for command-scoped facilities such as `cwd` and `ui`.
- **Change** — Corrected `/okf-init`, `/okf-update`, and `/okf-compact`, aligned the Pi harness with the runtime API, and added extension and test sources to TypeScript checking.
- **Change** — Released `pi-okf` 0.3.3 after discovering that 0.3.2 was already present in the npm registry and could not be overwritten.
- **Question** — Should release automation check npm for existing versions before selecting the next package version?
- **Question** — Should one release-validation script combine `validate`, `test:pi`, `build`, and `npm pack --dry-run`?

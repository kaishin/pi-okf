---
type: architecture
title: Pi extension integration
description: How pi-okf exposes commands, tools, and skills through the Pi package API.
resource: https://github.com/kaishin/pi-okf
tags:
  - pi
  - extension
  - commands
  - testing
generated:
  by: process:pi-okf
  at: "2026-08-14T00:00:00Z"
---

# Pi extension integration

## Package resources

`package.json` declares `extensions/okf.ts` under `pi.extensions`, `prompts/` under `pi.prompts`, and `skills/` under `pi.skills`. The npm package therefore ships executable Pi behavior, slash-command aliases, and the OKF workflow instructions. The CLI remains independently available through `bin/pi-okf.js`.

## Command dispatch

The package has two command execution patterns:

- `/okf-init`, `/okf-update`, `/okf-upgrade`, and `/okf-compact` are package prompt templates so Pi discovers them as slash commands. Before template expansion, the extension's `input` hook transforms each raw alias into `/skill:okf` plus a short workflow request and the original arguments. Pi then performs its built-in skill expansion and renders the full instructions as a compact, expandable skill block.
- `/okf-validate` and `/okf-inspect` remain deterministic extension commands. They resolve paths from `ctx.cwd` and report through `ctx.ui.notify(...)` without starting an LLM workflow.
- `okf_spec` fetches the authoritative current specification from GoogleCloudPlatform/knowledge-catalog before authoring or upgrading.

The prompt-template bodies provide short fallbacks if the aliases are loaded without the extension. The extension's LLM-callable tools use their execution context for the current working directory and return both textual content and structured details.

## Regression coverage

`tests/pi-harness.test.ts` verifies that authoring aliases are not registered as extension commands and that the `input` hook rewrites each alias to `/skill:okf` while preserving its arguments. The harness does not mock `sendUserMessage`, so it cannot mask a return to visible generated-prompt dispatch.

`tsconfig.json` includes `extensions/**/*.ts` and `tests/**/*.ts`, so `npm run check` verifies extension API usage against the installed Pi types. Because extension and test imports use `.ts` suffixes, the no-emit check enables `allowImportingTsExtensions`; `tsconfig.build.json` disables it while emitting only `src/**/*.ts`.

## Sources

- `package.json`
- `extensions/okf.ts`
- `prompts/okf-init.md`
- `prompts/okf-update.md`
- `prompts/okf-upgrade.md`
- `prompts/okf-compact.md`
- `skills/okf/SKILL.md`
- `extensions/core.ts`
- `tests/pi-harness.test.ts`
- `tsconfig.json`
- `tsconfig.build.json`
- `README.md`, “Pi package (optional)”

## Related knowledge

- [Publish the npm package](/playbooks/publish-npm-package.md)

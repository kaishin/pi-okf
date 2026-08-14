---
type: playbook
title: Publish the npm package
description: Version, validate, publish, and install a pi-okf npm release.
resource: https://www.npmjs.com/package/pi-okf
tags:
  - npm
  - release
  - pi
  - validation
generated:
  by: process:pi-okf
  at: "2026-08-14T00:00:00Z"
---

# Publish the npm package

## Prepare a version

Update both `package.json` and `package-lock.json` without creating an automatic Git tag:

```bash
npm version patch --no-git-tag-version
```

Published npm versions are immutable. Check the registry before publishing, and choose a new version if the candidate already exists:

```bash
npm view pi-okf version versions --json
```

## Validate the release

Run the repository's static checks, unit tests, Pi integration harness, build, and package inventory:

```bash
npm run validate
npm run test:pi
npm run build
npm pack --dry-run --json
```

The package inventory must include `extensions/okf.ts` and `skills/okf/SKILL.md`, as declared by the `files` and `pi` fields in `package.json`.

## Publish and verify

```bash
npm publish
npm view pi-okf version
```

As of 2026-08-09, the registry reported `0.3.3` after publishing the command-dispatch fix.

## Refresh a Pi installation

For an unpinned npm package source:

```bash
pi update npm:pi-okf
```

For a version-pinned source, install the released version explicitly:

```bash
pi install npm:pi-okf@0.3.3
```

Restart Pi or run `/reload` after updating. Reloading before updating only reloads the already-installed package files; it does not load changes from a separate source checkout.

## Related knowledge

- [Pi extension integration](/architecture/pi-extension.md)

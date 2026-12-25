---
title: Handle security advisories in Jest's own dependencies
impact: MEDIUM
description: npm audit reports findings in a fresh Jest 30.5.2 install that no Jest 30 release clears. Do not run npm audit fix --force; refresh the lockfile, then override the packages if the audit must be clean.
tags: config, security, audit, dependencies, npx, overrides, jsdom
---

# Handle security advisories in Jest's own dependencies

## Problem

`npm audit` reports advisories in the packages that Jest 30.5.2 and `jest-environment-jsdom` 30.5.2 install. The fix npm offers, `npm audit fix --force`, installs an older Jest (30.4.2) that still has findings. `npx jest` has a trap of its own: when Jest is not installed in the project, it can download and run the latest release instead of the version in `package.json`.

## Incorrect

```bash
# BUG: downgrades to jest 30.4.2 and jest-environment-jsdom 30.4.1; the audit still has findings
npm audit fix --force
```

```bash
# BUG: before `npm ci`, with no terminal or with CI set, npm does not ask: it downloads the latest Jest
# and runs it, even when package.json pins another major version
npx jest
```

## Correct

```bash
npm ci                    # install the versions in the lockfile first
npx --no-install jest     # fails instead of downloading when Jest is missing
npm audit fix             # without --force: updates inside the ranges that Jest allows
```

If the audit must be clean, override the packages in `package.json`, and remove the overrides when a Jest release no longer needs them:

```json
{
  "overrides": {
    "glob": "^14.0.9",
    "minimatch": "^11.0.23",
    "parse5": "^8.1.1"
  }
}
```

With these overrides, a fresh install of Jest and `jest-environment-jsdom` 30.5.2 has no findings, and a jsdom test with `--coverage` passes. Override `glob` and `minimatch` together: one alone leaves findings. The versions are outside the ranges that Jest and jsdom declare, so run the whole suite after adding them. They need Node.js 20.19 or later; on Node.js 18, `parse5` 8 fails to load. pnpm and Bun have an `overrides` setting too, and Yarn calls it `resolutions`.

## What the Advisories Mean for Jest

| Package | Advisory | Does a Jest 30.5.2 run reach it? | Fix |
|---|---|---|---|
| `cross-spawn` before 7.1.1 | GHSA-ghv9-86vm-4v8m (critical), GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | Windows only. Jest uses it to call `git`, `hg` or `sl` for `--onlyChanged` and `--changedSince` | Inside Jest's range: `npm audit fix` or a lockfile refresh |
| `parse5` before 8.1.1, through `jest-environment-jsdom` | GHSA-wp8c-jm64-5g84 (high) | Yes. HTML with two low surrogates in a row throws `RangeError: Invalid code point`, and the test fails | Override |
| `minimatch` before 11.0.8 | GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 (moderate) | The first, through a pattern in the `projects` config; whoever writes that config can already run code. The second, no | Override |
| `glob` before 14.0.6 | GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c (moderate) | No. Jest passes neither an `AbortSignal` nor `ignore` | Override |

## Install Scripts

Jest 30.5 depends on `@parcel/watcher`, which declares an install script. Jest does not need it to run: a test passes with install scripts turned off. pnpm 11 and later end `pnpm add -D jest` with exit code 1 until you decide about that script. Refuse it in `pnpm-workspace.yaml`:

```yaml
allowBuilds:
  "@parcel/watcher": false
```

## Why

- **A forced fix trades a known state for an older one.** It changes the test runner's version and does not clear the audit.
- **An audit level is not a reachability check.** Most of these findings need input that Jest never passes on. Say which ones the project reaches instead of reporting the count.
- **A download at run time skips the lockfile.** The tests then run on a version nobody reviewed, and can pass on the wrong major version.

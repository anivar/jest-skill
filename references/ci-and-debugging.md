# CI & Debugging Reference

## Contents

- CI Optimization
- Debugging
- Troubleshooting
- Watch Mode
- Reporters

## CI Optimization

Install before you run: without a terminal or with `CI` set, `npx jest` downloads and runs the latest
Jest when the project has none installed. `npx --no-install jest` fails instead. See
`rules/config-dependency-audit.md`.

### Worker Configuration

```bash
# Serial execution — best for small suites or memory-constrained CI
npx jest --runInBand

# Fixed workers
npx jest --maxWorkers=2

# Percentage of CPUs
npx jest --maxWorkers=50%
```

### Sharding (Jest 28+)

Split tests across parallel CI jobs:

```bash
# 4 parallel CI jobs
npx jest --shard=1/4  # Job 1
npx jest --shard=2/4  # Job 2
npx jest --shard=3/4  # Job 3
npx jest --shard=4/4  # Job 4
```

Jest distributes test files deterministically so each shard runs a different subset.

### CI-Specific Config

```javascript
// jest.config.js
module.exports = {
  ...(process.env.CI && {
    maxWorkers: 2,
    bail: 1,
    verbose: false,
    coverageReporters: ['text-summary', 'lcov'],
  }),
};
```

### Cache

Jest caches transformed files and dependency graphs. In CI:

```bash
# Cache directory (default: jest_<user id> in the system temp directory)
npx jest --cacheDirectory=.jest-cache

# Clear cache
npx jest --clearCache

# Disable cache (for debugging)
npx jest --no-cache
```

Cache the `.jest-cache` directory in CI for faster subsequent runs:

```yaml
# GitHub Actions
- uses: actions/cache@v6
  with:
    path: .jest-cache
    key: jest-${{ runner.os }}-${{ hashFiles('**/jest.config.*') }}
```

Jest runs the code it finds in this directory. An edited entry with a matching checksum runs even
though the source file is unchanged (measured on Jest 30.5.2). So:

- Do not share the directory between trusted jobs and jobs that run untrusted pull requests, for
  example on a self-hosted runner or a shared volume. Run a release job with `--no-cache`.
- On a machine with other users, set `cacheDirectory` to a folder that only you can write to. Jest does
  not check who owns the default one, and its path is predictable.

### Bail on First Failure

```bash
npx jest --bail          # stop after first failed test suite
npx jest --bail=3        # stop after 3 failed test suites
```

### Detect Open Handles

```bash
npx jest --detectOpenHandles
```

Warns about handles (timers, connections, listeners) that prevent Jest from exiting cleanly.

Upstream: "This implies `--runInBand`, making tests run serially. Implemented using
`async_hooks`. This option has a significant performance penalty and should only be used for
debugging." Use it for local diagnosis, never as a standing CI flag.

### Force Exit

```bash
npx jest --forceExit
```

Forcefully exits after tests complete. Use as a last resort — `--detectOpenHandles` is preferred to find the root cause.

## Debugging

### List tests without running them

`--collectTests` loads each test file and prints the suites and test names without running any
test or hook. It expands `test.each` and `describe.each` to one entry per case, marks skipped and
todo tests, and its counts match a run in which every selected test passes, also under
`--testNamePattern`. Add `--json` for machine-readable output.

```bash
npx jest --collectTests
```

### Retry and unhandled-rejection output

Since Jest 30.5, the retry log and unhandled-rejection reports print nested `cause` chains and
the inner errors of an `AggregateError` with code frames.

### Node Inspector

```bash
# Debug in Chrome DevTools
node --inspect-brk node_modules/.bin/jest --runInBand

# Then open chrome://inspect in Chrome
```

`--runInBand` is required — debugging multiple workers is not practical.

### VS Code Launch Config

```json
{
  "type": "node",
  "request": "launch",
  "name": "Jest Debug",
  "program": "${workspaceFolder}/node_modules/.bin/jest",
  "args": [
    "--runInBand",
    "--no-cache",
    "${relativeFile}"
  ],
  "console": "integratedTerminal",
  "internalConsoleOptions": "neverOpen"
}
```

### Debug Specific Test

```json
{
  "type": "node",
  "request": "launch",
  "name": "Jest Debug Current Test",
  "program": "${workspaceFolder}/node_modules/.bin/jest",
  "args": [
    "--runInBand",
    "--no-cache",
    "--testPathPatterns",
    "${relativeFile}",
    "--testNamePattern",
    "test name pattern"
  ]
}
```

Jest 29 and earlier use the singular `--testPathPattern`; Jest 30 renamed it to
`--testPathPatterns`, which accepts multiple space-separated patterns and is command-line-only
(not valid in a config file). The two spellings are mutually exclusive — passing the singular
form to Jest 30 aborts the run. `--testNamePattern` was **not** renamed.

### console.log in Tests

Jest buffers console output by default. To see it immediately:

```bash
npx jest --verbose
```

Or suppress console output for cleaner test output:

```javascript
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
```

## Troubleshooting

### "Your test suite must contain at least one test"

- Tests defined inside async callbacks are not registered.
- Check for `(async () => { test(...) })()` pattern.
- Ensure `test()` calls are at the top level or inside synchronous `describe()`.

### "Cannot use import statement outside a module"

- A `node_modules` package ships ESM but Jest expects CJS.
- Fix: let the package through to the transformer **and** give the transformer a project-wide
  Babel config. The pattern alone fails with the same error, because `babel-jest` without a
  project config does not compile `import`/`export`, and a `.babelrc` does not apply inside
  `node_modules` (see `rules/config-transform-node-modules.md`).

```javascript
// jest.config.js
module.exports = {
  transformIgnorePatterns: ['/node_modules/(?!(esm-package)/)', '\\.pnp\\.[^\\/]+$'],
};
```

```javascript
// babel.config.js — project-wide, so it applies inside node_modules
module.exports = {
  presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
};
```

On Node.js 24.9 and later, `NODE_OPTIONS=--experimental-vm-modules npx jest` lets Jest
`require()` the ES module with no transform, unless its module graph uses top-level `await`.

### "Async callback was not invoked within the 5000 ms timeout"

- `done()` callback was never called.
- Wrap `expect` in try/catch and call `done(error)` in catch.
- Or switch to async/await.

### "ReferenceError: X is not defined" in jest.mock factory

- Variable is not initialized when the hoisted factory runs.
- Prefix variable with `mock` or define values inline.

### Tests pass individually but fail together

- Shared mutable state between tests.
- Missing mock restoration.
- Fix: use `beforeEach` to reset state, `clearMocks: true` and `restoreMocks: true` in config.

### Tests pass locally but fail in CI

- Worker count mismatch (too many workers for CI container).
- Use `--maxWorkers=2` or `--runInBand` in CI.
- Race conditions exposed by different execution order.
- Open handles that a slower CI machine exposes: run `--detectOpenHandles` locally and close
  them in `afterAll`, rather than adding `--forceExit` to the CI command.

### Jest hangs after tests complete

```bash
npx jest --detectOpenHandles
```

It names the handle that keeps the process alive. Close it in `afterAll`; `--forceExit` hides the
leak and is a last resort. Common causes:
- Open database connections
- Running HTTP servers
- Uncleared intervals/timers
- Unclosed event listeners

Remember `--detectOpenHandles` implies `--runInBand`, so this command runs the whole suite
serially.

### Unhandled-rejection failures reported against the wrong test (or one you already caught)

```bash
npx jest --waitForUnhandledRejections
```

Config equivalent: `waitForUnhandledRejections: true`. It "gives one event loop turn to handle
`rejectionHandled`, `uncaughtException` or `unhandledRejection`. Without this flag Jest may
report false-positive errors (e.g. actually handled rejection reported) or not report actually
unhandled rejection (or report it for different test case)." It "may add a noticeable overhead
for fast test suites" — turn it on while diagnosing, not by default.

### Slow test startup

```bash
# Profile Jest startup
npx jest --showConfig  # check for expensive transforms
npx jest --listTests   # verify test discovery isn't scanning too much
```

Common fixes:
- Use `@swc/jest` instead of `ts-jest` for a faster TypeScript transform (with `isolatedModules: true` in `tsconfig.json`, `ts-jest` also skips type-checking).
- Exclude unnecessary directories with `testPathIgnorePatterns`.
- Use `--shard` to split across CI jobs.

## Watch Mode

```bash
npx jest --watch          # re-run on file changes (git-aware)
npx jest --watchAll       # re-run on any file change

# Watch mode commands:
# f — run only failed tests
# o — run only changed tests (default)
# p — filter by filename pattern
# t — filter by test name pattern
# a — run all tests
# u — update failing snapshots
# q — quit
```

## Reporters

### Inside an AI agent

Since Jest 30.3, Jest checks for agent environment variables (`AI_AGENT`, `CLAUDECODE`,
`CLAUDE_CODE`, `CURSOR_AGENT`, `CODEX_SANDBOX`, `GEMINI_CLI`, `OPENCODE` and others). When one is
set and the config has no `reporters`, it uses an agent reporter that prints only the files with
failures, with their console output, and the summary. Passing files and their `console.log` output
are not printed. Pass `--reporters=default`, or set `reporters` in the config, to get the full
output. Measured on Jest 30.5.2.

```bash
npx jest --reporters=default
```

### Configured reporters

```javascript
// jest.config.js
module.exports = {
  reporters: [
    'default',
    ['jest-junit', {
      outputDirectory: './reports',
      outputName: 'jest-junit.xml',
    }],
    ['jest-html-reporter', {
      outputPath: './reports/test-report.html',
    }],
  ],
};
```

### GitHub Actions Reporter

```yaml
- name: Run tests
  run: npx jest --ci --reporters=default --reporters=jest-junit
  env:
    JEST_JUNIT_OUTPUT_DIR: ./reports
```

A failure message contains the received values, and the report file stores it, as does
`--json --outputFile`. Use test credentials, so that an uploaded report cannot hold a real one.

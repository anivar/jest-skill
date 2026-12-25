---
title: __mocks__ directory conventions
impact: MEDIUM
description: Manual mocks in __mocks__ follow specific directory placement rules. A misplaced user-module mock never activates; a package mock in any __mocks__ folder replaces the package in every test.
tags: module, manual-mock, __mocks__, directory, conventions
---

# __mocks__ directory conventions

## Problem

Jest looks for manual mocks in `__mocks__` directories, but the placement rules differ for user modules vs node_modules. A mock for a user module in the wrong directory never activates, and Jest silently uses the real module. A mock for a package is the opposite: it activates from any `__mocks__` folder under `roots`, for the whole project.

## Incorrect

```
# CONFUSING: a package mock in src/ looks local, but every test in the project gets it
src/
├── __mocks__/
│   └── axios.js        ← MISPLACED: replaces axios everywhere; keep it adjacent to node_modules
├── utils/
│   ├── __mocks__/
│   │   └── helpers.js   ← Correct for user module
│   └── helpers.js
└── app.test.js
```

## Correct

```
# Correct directory structure
project-root/
├── __mocks__/             ← node_module mocks go here (adjacent to node_modules)
│   └── axios.js
├── node_modules/
│   └── axios/
├── src/
│   ├── utils/
│   │   ├── __mocks__/     ← user module mocks go next to the real module
│   │   │   └── helpers.js
│   │   └── helpers.js
│   └── app.test.js
```

## Rules

| Module type | Mock location | Auto-mocked? |
|---|---|---|
| **User module** (`./utils/helpers`) | `./utils/__mocks__/helpers.js` | No — must call `jest.mock('./utils/helpers')` |
| **Node module** (`axios`) | `<rootDir>/__mocks__/axios.js` | Yes — auto-used without `jest.mock('axios')` |
| **Scoped package** (`@scope/pkg`) | `__mocks__/@scope/pkg.js` | Yes — auto-used |
| **Core Node module** (`fs`, `path`) | `<rootDir>/__mocks__/fs.js` | No — `jest.mock('fs')` is required; built-ins are not mocked by default |

The two auto-used rows hold when `__mocks__` sits adjacent to `node_modules` — "unless you configured `roots` to point to a folder other than the project root".

## A Package Mock Applies to Every Test

Jest finds a package mock by its path after `__mocks__/`, in any folder under `roots`. So `src/lib/__mocks__/jsonwebtoken.js`, written for your own `src/lib/jsonwebtoken.js`, also replaces the `jsonwebtoken` package in every test, with no `jest.mock()` line to show it (measured on Jest 30.5.2). A test that checks authentication or signatures can then pass against the fake. Ask for the real package there:

```javascript
jest.unmock('jsonwebtoken'); // the real verify(), whatever __mocks__ folders hold

test('rejects a forged token', () => {
  const jwt = require('jsonwebtoken');
  expect(() => jwt.verify('forged.token.value', 'test-key')).toThrow();
});
```

## Manual Mock File Content

```javascript
// __mocks__/axios.js — manual mock for node_module
const axios = {
  get: jest.fn(() => Promise.resolve({ data: {} })),
  post: jest.fn(() => Promise.resolve({ data: {} })),
  create: jest.fn(function () { return this; }),
};

module.exports = axios;
```

```javascript
// src/utils/__mocks__/helpers.js — manual mock for user module
const helpers = jest.createMockFromModule('../helpers');

// Override specific functions
helpers.formatDate = jest.fn(() => '2024-01-01');

module.exports = helpers;
```

## Why

- **Third-party node_modules mocks auto-activate** because they are external dependencies you almost always want to control in tests. This does not extend to Node's own built-ins: "If we want to mock Node's built-in modules (e.g.: `fs` or `path`), then explicitly calling e.g. `jest.mock('path')` is **required**, because built-in modules are not mocked by default."
- **User module mocks require explicit `jest.mock()`** because you usually want the real implementation and only mock selectively.
- `jest.createMockFromModule()` auto-generates mocks for all exports, which you can then override selectively. This is safer than writing the entire mock by hand because it stays in sync with the real module's export shape.

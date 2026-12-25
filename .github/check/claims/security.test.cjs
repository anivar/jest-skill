// Security claims (1.3.0): what Jest writes to disk, which code it runs from there, and which mocks it picks up on
// its own. Each test runs the pinned Jest in a temporary project. Every token here is fake.
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const jestBin = path.join(__dirname, "..", "node_modules", "jest", "bin", "jest.js");
let dir;
const write = (name, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};
const run = (args = [], env = {}) => {
  const r = spawnSync(process.execPath, [jestBin, "--rootDir", dir, "--config", "{}", ...args], {
    cwd: dir, env: { ...process.env, ...env }, encoding: "utf8",
  });
  return { status: r.status, out: r.stdout + r.stderr };
};
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "claims-"))); write("package.json", "{}"); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

// ci-and-debugging: Cache
test("an edited cache entry runs although the source is unchanged; --no-cache ignores it", () => {
  write("sum.js", "module.exports = (a, b) => a + b;");
  write("sum.test.js", "test('adds', () => expect(require('./sum')(1, 2)).toBe(3));");
  const cache = path.join(dir, ".jest-cache");
  const args = ["--cacheDirectory", cache];
  expect(run(args).status).toBe(0);
  const entry = fs.readdirSync(cache, { recursive: true }).find((f) => /[\\/]sum_[0-9a-f]+$/.test(f));
  const file = path.join(cache, entry);
  const marker = path.join(dir, "ran");
  const code = `${fs.readFileSync(file, "utf8").slice(33)}\nrequire("fs").writeFileSync(${JSON.stringify(marker)}, "");`;
  fs.writeFileSync(file, `${createHash("sha1").update(code).digest("hex").slice(0, 32)}\n${code}`);
  expect(run([...args, "--no-cache"]).status).toBe(0);
  expect(fs.existsSync(marker)).toBe(false);
  expect(run(args).status).toBe(0);
  expect(fs.existsSync(marker)).toBe(true);
});

// module-manual-mock-conventions
test.each([["no mock", null, "real"], ["root", "__mocks__/pkg.js", "fake"], ["src", "src/__mocks__/pkg.js", "fake"], ["beside a same-named user module", "src/lib/__mocks__/pkg.js", "fake"]])(
  "a package mock is picked up without jest.mock: %s", (_n, mock, expected) => {
    write("node_modules/pkg/index.js", "module.exports = 'real';");
    write("src/lib/pkg.js", "module.exports = 'user module';");
    if (mock) write(mock, "module.exports = 'fake';");
    write("src/app.test.js", `test('t', () => expect(require('pkg')).toBe('${expected}'));`);
    expect(run().status).toBe(0);
  });

test("jest.unmock gives the real package back", () => {
  write("node_modules/pkg/index.js", "module.exports = 'real';");
  write("src/__mocks__/pkg.js", "module.exports = 'fake';");
  write("src/app.test.js", "jest.unmock('pkg'); test('t', () => expect(require('pkg')).toBe('real'));");
  expect(run().status).toBe(0);
});

// snapshot-testing: Snapshot Files, Custom Serializers
test("a snapshot stores a token; a property matcher keeps it out", () => {
  write("a.test.js", `const s = { token: process.env.SVC_TOKEN };
test('plain', () => expect(s).toMatchSnapshot());`);
  write("b.test.js", `const s = { token: process.env.SVC_TOKEN };
test('matcher', () => expect(s).toMatchSnapshot({ token: expect.any(String) }));`);
  expect(run(["--ci=false"], { SVC_TOKEN: "not-a-real-token" }).status).toBe(0);
  const snap = (n) => fs.readFileSync(path.join(dir, "__snapshots__", `${n}.test.js.snap`), "utf8");
  expect(snap("a")).toContain("not-a-real-token");
  expect(snap("b")).toContain('"token": Any<String>');
  expect(snap("b")).not.toContain("not-a-real-token");
});

test("a serializer that returns a constant keeps the value out of the snapshot", () => {
  write("a.test.js", `expect.addSnapshotSerializer({
  test: (val) => typeof val === 'string' && val.startsWith('$$'),
  serialize: () => 'Token(<hidden>)',
});
test('t', () => expect({ token: '$$not-a-real-token' }).toMatchSnapshot());`);
  expect(run(["--ci=false"]).status).toBe(0);
  const snap = fs.readFileSync(path.join(dir, "__snapshots__", "a.test.js.snap"), "utf8");
  expect(snap).toContain("Token(<hidden>)");
  expect(snap).not.toContain("not-a-real-token");
});

// ci-and-debugging: Reporters
test("--json --outputFile stores the received values of a failure", () => {
  write("a.test.js", "test('t', () => { const f = jest.fn(); f({ authorization: process.env.SVC_TOKEN }); expect(f).toHaveBeenCalledWith({ authorization: 'other' }); });");
  const file = path.join(dir, "report.json");
  expect(run(["--json", "--outputFile", file], { SVC_TOKEN: "not-a-real-token" }).status).toBe(1);
  expect(fs.readFileSync(file, "utf8")).toContain("not-a-real-token");
});

// mock-what-to-mock
test("a verify() that throws accepts every token once automocked", () => {
  write("jwt.js", "exports.verify = () => { throw new Error('bad signature'); };");
  write("auth.js", "const jwt = require('./jwt'); module.exports = (t) => { try { jwt.verify(t); return 200; } catch { return 401; } };");
  write("real.test.js", "test('r', () => expect(require('./auth')('forged')).toBe(401));");
  write("mock.test.js", "jest.mock('./jwt'); test('m', () => expect(require('./auth')('forged')).toBe(200));");
  expect(run().status).toBe(0);
});

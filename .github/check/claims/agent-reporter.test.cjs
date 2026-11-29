// perf-agent-reporter (1.2.7): with an agent environment variable set and no `reporters` in the config,
// Jest 30.3+ hides passing files and their console output; --reporters=default shows them again.
// The fixture has two passing files: Jest prints console output as it happens when it runs one file.
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const jestBin = path.join(__dirname, "..", "node_modules", "jest", "bin", "jest.js");
const config = path.join(__dirname, "agent-fixture", "jest.config.cjs");
const AGENT_VARS = ["AI_AGENT", "CLAUDECODE", "CURSOR_AGENT", "GEMINI_CLI"];

function run(env, args = []) {
  const clean = { ...process.env };
  for (const name of AGENT_VARS) delete clean[name];
  const result = spawnSync(process.execPath, [jestBin, "--config", config, "--ci", ...args], {
    env: { ...clean, ...env },
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  return result.stdout + result.stderr;
}

test("without an agent variable, the passing file and its console output appear", () => {
  const out = run({});
  expect(out).toContain("pass.spec.cjs");
  expect(out).toContain("visible-only-with-default-reporter");
});

test.each(AGENT_VARS)("with %s set, the passing file and its console output are hidden", (name) => {
  const out = run({ [name]: "1" });
  expect(out).not.toContain("pass.spec.cjs");
  expect(out).not.toContain("visible-only-with-default-reporter");
});

test("--reporters=default shows them again inside an agent", () => {
  const out = run({ AI_AGENT: "1" }, ["--reporters=default"]);
  expect(out).toContain("pass.spec.cjs");
  expect(out).toContain("visible-only-with-default-reporter");
});

test("with one test file, the PASS line is hidden but console output still prints", () => {
  const out = run({ AI_AGENT: "1" }, ["pass.spec.cjs"]);
  expect(out).not.toContain("PASS");
  expect(out).toContain("visible-only-with-default-reporter");
});

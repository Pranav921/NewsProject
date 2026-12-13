import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import * as e2eEnv from "../e2e/support/env.ts";
import * as e2eGuard from "../e2e/support/guard.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/ci.yml");
const [checksJob, e2eJob] = workflow.split(/^ {2}e2e:$/m);

function playwrightConfig(env) {
  const { outputText } = ts.transpileModule(read("playwright.config.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports, process: { env },
    require: (name) => name === "@playwright/test"
      ? { defineConfig: (config) => config }
      : name.endsWith("/guard") ? e2eGuard : e2eEnv,
  });
  // A copy made in this realm, so deepEqual compares values only.
  return JSON.parse(JSON.stringify(exports.default));
}

test(".nvmrc, package.json and CI name the same Node major and minor", () => {
  const version = read(".nvmrc").trim();
  assert.match(version, /^\d+\.\d+$/);
  assert.equal(JSON.parse(read("package.json")).engines.node, `${version}.x`);
  assert.equal(workflow.match(/node-version-file: \.nvmrc/g).length, 2);
  assert.doesNotMatch(workflow, /node-version:/);
});

test("CI keeps the existing checks, audits production advisories and runs the public browser suite", () => {
  for (const command of ["npm run lint", "npx tsc --noEmit", "npm test", "npm run build", "npm audit --omit=dev --audit-level=high"]) {
    assert.ok(checksJob.includes(`run: ${command}\n`), command);
  }
  assert.match(e2eJob, /runs-on: ubuntu-latest/);
  assert.match(e2eJob, /CI: "true"/);
  assert.match(e2eJob, /run: npm run test:e2e\n/);
  assert.match(e2eJob, /if: failure\(\)\n\s+uses: actions\/upload-artifact@/);
  assert.match(e2eJob, /playwright-report\/\n\s+test-results\//);
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(workflow, /secrets\.|pull_request_target|test:e2e:all/);
});

test("Playwright retries once and writes an HTML report only when CI is set", () => {
  const local = playwrightConfig({});
  assert.equal(local.retries, 0);
  assert.equal(local.reporter, "list");

  const ci = playwrightConfig({ CI: "true" });
  assert.equal(ci.retries, 1);
  assert.deepEqual(ci.reporter, [["list"], ["html", { open: "never" }]]);

  for (const config of [local, ci]) {
    assert.equal(config.use.channel, "chrome");
    assert.equal(config.use.trace, "retain-on-failure");
    assert.equal(config.webServer.reuseExistingServer, false);
    assert.equal(config.testIgnore, "**/backend/**");
  }
});

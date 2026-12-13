import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

// The Sentry bundler plugin reads a local `.env.sentry-build-plugin` token on its own,
// so the config must disable uploads/releases explicitly everywhere except Vercel.
// Loads the real next.config.ts (with module interop, as Next does) and resolves its
// default export, capturing what the config did with Sentry for a given build environment.
async function loadConfig(env) {
  const url = new URL("../next.config.ts", import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const nativeRequire = createRequire(url);
  const loaded = { sentryImported: false, options: undefined };
  const exports = {};
  runInNewContext(outputText, {
    exports, process: { env }, __dirname: fileURLToPath(new URL("..", import.meta.url)),
    require: (name) => {
      if (name !== "@sentry/nextjs") return nativeRequire(name);
      loaded.sentryImported = true;
      return { withSentryConfig: (config, options) => { loaded.options = options; return config; } };
    },
  });
  loaded.config = typeof exports.default === "function" ? await exports.default() : exports.default;
  loaded.shouldUseSentryBuildPlugin = exports.shouldUseSentryBuildPlugin;
  return loaded;
}

// The parts of the config that must not depend on Sentry, as plain data.
async function plainSettings({ config }) {
  return JSON.parse(JSON.stringify({ ...config, headers: await config.headers() }));
}

test("the Sentry build plugin is used only on Vercel or with a Sentry token or DSN", async () => {
  const { shouldUseSentryBuildPlugin } = await loadConfig({});
  for (const env of [{ VERCEL: "1" }, { SENTRY_AUTH_TOKEN: "sntrys_fixture" }, { NEXT_PUBLIC_SENTRY_DSN: "https://key@example.invalid/1" }]) {
    assert.equal(shouldUseSentryBuildPlugin(env), true, JSON.stringify(env));
  }
  for (const env of [{}, { CI: "true" }, { VERCEL: "0" }, { SENTRY_AUTH_TOKEN: "", NEXT_PUBLIC_SENTRY_DSN: "" }]) {
    assert.equal(shouldUseSentryBuildPlugin(env), false, JSON.stringify(env));
  }
});

test("without a reason to use it, @sentry/nextjs is not imported and the config is otherwise unchanged", async () => {
  const wrapped = await loadConfig({ VERCEL: "1" });
  assert.equal(wrapped.sentryImported, true);
  for (const env of [{}, { CI: "true" }, { VERCEL: "0" }, { SENTRY_AUTH_TOKEN: "", NEXT_PUBLIC_SENTRY_DSN: "" }]) {
    const plain = await loadConfig(env);
    assert.equal(plain.sentryImported, false, JSON.stringify(env));
    assert.deepEqual(await plainSettings(plain), await plainSettings(wrapped));
  }
});

test("Sentry source maps and releases are produced only by builds running on Vercel", async () => {
  for (const env of [{ SENTRY_AUTH_TOKEN: "sntrys_fixture", SENTRY_ORG: "org", SENTRY_PROJECT: "project" }, { NEXT_PUBLIC_SENTRY_DSN: "https://key@example.invalid/1" }]) {
    const { options } = await loadConfig(env);
    assert.equal(options.sourcemaps.disable, true, JSON.stringify(env));
    assert.equal(options.release.create, false); assert.equal(options.release.finalize, false);
  }
  for (const env of [{ VERCEL: "1", VERCEL_ENV: "production" }, { VERCEL: "1", VERCEL_ENV: "preview" }]) {
    const { options } = await loadConfig(env);
    assert.equal(options.sourcemaps.disable, false, JSON.stringify(env));
    assert.equal(options.release.create, true); assert.equal(options.release.finalize, true);
    assert.equal(options.tunnelRoute, "/monitoring", "the rest of the Sentry config is unchanged");
  }
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);
const React = nativeRequire("react");
const { renderToStaticMarkup } = nativeRequire("react-dom/server");

function load(path, imports) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, { exports, require(name) {
    if (name === "react/jsx-runtime") return nativeRequire(name);
    assert.ok(Object.hasOwn(imports, name), `Unexpected dependency ${name}`);
    return imports[name];
  } });
  return exports;
}

// The server render is what a reader has before React hydrates the page.
const serverHydration = load("lib/use-hydrated.ts", { react: React });
const mounted = { useHydrated: () => true };

const FORMS = [
  ["components/AuthPanel.tsx", "AuthPanel"],
  ["components/UpdatePasswordForm.tsx", "UpdatePasswordForm"],
];

function render(path, name, hydration) {
  const component = load(path, {
    react: React,
    "next/link": { default: "a" },
    "next/navigation": { useRouter: () => ({}) },
    "@/lib/analytics": {},
    "@/lib/auth-client": {},
    "@/lib/auth-focus": {},
    "@/lib/auth-messages": {},
    "@/lib/supabase/load-client": { preloadSupabaseClient() {} },
    "@/lib/use-hydrated": hydration,
  })[name];
  const html = renderToStaticMarkup(React.createElement(component));
  return { form: html.match(/<form\b[^>]*>/)[0], submit: html.match(/<button\b[^>]*type="submit"[^>]*>/)[0] };
}

test("password forms cannot be submitted natively: post, and disabled until mounted", () => {
  for (const [path, name] of FORMS) {
    const before = render(path, name, serverHydration);
    assert.match(before.form, /method="post"/, name);
    assert.match(before.submit, /\sdisabled=""/, name);
    assert.doesNotMatch(render(path, name, mounted).submit, /\sdisabled=""/, name);
  }
});

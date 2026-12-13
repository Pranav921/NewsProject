import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("app/globals.css");

const token = (name) => {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, "i"));
  assert.ok(match, `missing --${name}`);
  return match[1].slice(1).match(/../g).map((part) => parseInt(part, 16));
};
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

test("text tokens reach 4.5:1 on white and on the page background", () => {
  for (const name of ["foreground", "text-sub", "text-muted", "navy", "breaking", "accent"]) {
    for (const [surface, rgb] of [["white", [255, 255, 255]], ["background", token("background")]]) {
      const ratio = contrast(token(name), rgb);
      assert.ok(ratio >= 4.5, `--${name} on ${surface} is ${ratio.toFixed(2)}:1`);
    }
  }
  assert.ok(contrast(token("text-muted"), [255, 255, 255]) < contrast(token("text-sub"), [255, 255, 255]), "muted stays quieter than sub");
});

test("lead card text reaches 4.5:1 on the dark background", () => {
  const dark = token("hero-dark");
  assert.ok(contrast(token("hero-headline"), dark) >= 4.5);
  const opacities = [...read("components/LeadStoryCard.tsx").matchAll(/\btext-white\/(\d+)/g)].map((match) => Number(match[1]));
  assert.ok(opacities.length > 0);
  // The image placeholder sits on a 6% white panel, the lightest of the lead surfaces.
  const panel = dark.map((value) => value + (255 - value) * 0.06);
  for (const opacity of opacities) {
    const text = panel.map((value) => value + (255 - value) * (opacity / 100));
    assert.ok(contrast(text, panel) >= 4.5, `text-white/${opacity} is ${contrast(text, panel).toFixed(2)}:1`);
  }
});

// The public browser harness has no signed-in reader with alerts and no sponsor.
test("alert and sponsor controls keep a 44px hit area on phones", () => {
  const feed = read("components/NewsFeed.tsx");
  assert.match(feed, /aria-label="Close alert dialog"\s+className="hit-target /);
  assert.match(feed, /className="hit-target [^"]*"\s+href="\/account#alerts"\s*>\s*Edit \/ manage/);
  assert.match(read("components/InFeedSponsorCard.tsx"), /className="hit-target [^"]*"\s+href=\{sponsor\.ctaUrl\}/);
});

test("the account page keeps a single h1", () => {
  assert.equal(read("app/account/page.tsx").match(/<h1\b/g)?.length, 1);
  assert.doesNotMatch(read("components/AccountSettings.tsx"), /<h1\b/);
});

// Renders the real error pages with stand-ins for Next, Sentry and the logo.
function loadTsx(path, imports) {
  const exports = {};
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const nativeRequire = createRequire(import.meta.url);
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return nativeRequire(name);
      if (name.endsWith(".css")) return {};
      assert.ok(Object.hasOwn(imports, name), `Unexpected dependency ${name}`);
      return imports[name];
    },
  });
  return exports;
}

for (const path of ["app/error.tsx", "app/global-error.tsx"]) {
  test(`${path} handles a thrown render error without showing developer text`, () => {
    const nativeRequire = createRequire(import.meta.url);
    const { createElement } = nativeRequire("react");
    const { renderToStaticMarkup } = nativeRequire("react-dom/server");
    const captured = [];
    const link = { default: ({ children, ...props }) => createElement("a", props, children) };
    const screen = loadTsx("components/ErrorScreen.tsx", { "@/components/BrandLogo": { BrandIcon: () => null }, "next/link": link });
    const page = loadTsx(path, {
      "@/components/ErrorScreen": screen,
      "@sentry/nextjs": { captureException: (error) => captured.push(error) },
      react: { useEffect: (effect) => effect() },
    }).default;
    const error = Object.assign(new Error("secret stack detail"), { digest: "digest-123" });
    let retried = 0;
    const props = { error, retry: () => retried++ };

    const html = renderToStaticMarkup(createElement(page, props));
    assert.match(html, /Something went wrong/);
    assert.match(html, /Try again/);
    assert.match(html, /href="\/"/);
    assert.doesNotMatch(html, /secret stack detail|digest-123/);
    assert.deepEqual(captured, [error]);

    const find = (node) => (node?.props?.onRetry ? node : [node?.props?.children].flat().map((child) => child && find(child)).find(Boolean));
    find(page(props)).props.onRetry();
    assert.equal(retried, 1);
  });
}

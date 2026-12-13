import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { fromClientArticles, toClientArticles } from "../lib/client-articles.ts";
import * as categories from "../lib/news-categories.ts";
import { capLeadImageWidth } from "../lib/news-presentation.ts";
import * as seo from "../lib/seo.ts";
import * as preferences from "../lib/user-preferences.ts";

// Any import a test does not provide: every export is a function returning an empty list.
const stub = () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : () => []) });
const element = (type, props) => ({ type, props });

function load(path, imports, globals = {}) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: "module.tsx",
  }).outputText;
  const exports = {};
  const runtime = { "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: "fragment" } };
  runInNewContext(code, {
    exports,
    require: (name) => imports[name] ?? runtime[name] ?? stub(),
    process: { env: {} }, URL, Request, Response, ...globals,
  });
  return exports;
}

function find(node, matches) {
  if (Array.isArray(node)) return node.map((child) => find(child, matches)).find(Boolean);
  if (!node || typeof node !== "object") return matches(node) ? node : undefined;
  return matches(node) ? node : find(node.props?.children, matches);
}

const story = (index) => ({
  title: `Harbor city opens floating library number ${index}`,
  link: `https://publisher.example/news/2026/story-${index}`,
  source: "BBC News",
  summary: "Readers can borrow books. ".repeat(60).slice(0, 1500),
  publishedAt: "2026-12-01T11:55:00.000Z",
  category: "education",
  imageUrl: `https://img.example/${index}.jpg?w=1600`,
  guid: "a field the client never reads",
});

test("client props for 770 long stories serialize under 350 KB and keep the fields the views use", () => {
  const articles = Array.from({ length: 770 }, (_, index) => story(index));
  const rows = toClientArticles(articles);

  assert.ok(Buffer.byteLength(JSON.stringify(rows)) < 350 * 1024);
  const [first] = fromClientArticles(JSON.parse(JSON.stringify(rows)));
  const { guid, summary, ...kept } = articles[0];
  const { summary: shortened, ...received } = first;
  assert.ok(guid);
  assert.deepEqual(received, kept);
  assert.ok(shortened.length <= 223 && shortened.endsWith("...") && summary.startsWith(shortened.slice(0, -3)));
});

test("client props leave feed-length summaries, missing values and default categories unchanged in meaning", () => {
  const plain = { title: "T", link: "https://publisher.example/a", source: "NPR", summary: null, publishedAt: null, imageUrl: null };
  const feedLength = { ...plain, link: "https://publisher.example/b", summary: `${"a".repeat(220)}...`, category: "general" };
  const result = fromClientArticles(toClientArticles([plain, feedLength]));

  assert.deepEqual(result[0], plain);
  assert.equal(result[1].summary, feedLength.summary);
  assert.equal(result[1].category, undefined);
});

test("the lead image asks resizing publishers for at most 960 px and leaves signed URLs alone", () => {
  assert.equal(capLeadImageWidth("https://img.example/a.jpg?w=1600"), "https://img.example/a.jpg?w=960");
  assert.equal(capLeadImageWidth("https://img.example/a.jpg?width=1200&height=630"), "https://img.example/a.jpg?width=960&height=504");
  assert.equal(capLeadImageWidth("https://img.example/a.jpg?w=640"), "https://img.example/a.jpg?w=640");
  assert.equal(capLeadImageWidth("https://img.example/a.jpg?width=1200&s=abc"), "https://img.example/a.jpg?width=1200&s=abc");
  assert.equal(capLeadImageWidth("/og-image.png?width=1600"), "/og-image.png?width=960");
});

test("the signed-in feed writes no preferences on mount, and writes once after a reader changes one", async () => {
  // The client is loaded on demand, so a write lands a few microtasks later.
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  for (const initialPreferences of [null, { defaultSourceFilter: "all", defaultTimeFilter: "", defaultViewMode: "compact" }]) {
    const writes = [];
    const hooks = [];
    let cursor = 0;
    let effects = [];
    const slot = (create) => (hooks[cursor] ??= create(), hooks[cursor++]);
    const react = {
      useState: (initial) => {
        const state = slot(() => ({ value: typeof initial === "function" ? initial() : initial }));
        return [state.value, (next) => { state.value = typeof next === "function" ? next(state.value) : next; }];
      },
      useRef: (current) => slot(() => ({ current })),
      useMemo: (create) => create(),
      useCallback: (callback) => callback,
      useDeferredValue: (value) => value,
      useLayoutEffect: () => {},
      useEffect: (effect, deps) => {
        const state = slot(() => ({}));
        if (!state.deps || deps.some((dep, index) => !Object.is(dep, state.deps[index]))) effects.push(effect);
        state.deps = deps;
      },
      memo: (component) => component,
    };
    const supabase = { from: () => ({ upsert: (row) => ({ then: () => { writes.push(row); } }) }) };
    const { NewsFeed } = load("../components/NewsFeed.tsx", {
      react,
      "@/lib/user-preferences": preferences,
      "@/lib/news-categories": categories,
      "@/lib/supabase/load-client": { loadSupabaseBrowserClient: async () => supabase },
    }, { sessionStorage: { getItem: () => null } });
    const articles = [];
    const render = () => {
      cursor = 0;
      effects = [];
      const tree = NewsFeed({ articles, initialPreferences, userId: "reader" });
      effects.forEach((effect) => effect());
      return tree;
    };

    render();
    const tree = render();
    await settle();
    assert.deepEqual(writes, []);

    find(tree, (node) => node?.props?.id === "time-filter").props.onChange({ target: { value: "24h" } });
    render();
    await settle();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].default_time_filter, "24h");
  }
});

for (const [name, path, expected] of [
  ["homepage", "../app/page.tsx", ["saved_articles", "user_alert_keywords", "user_preferences"]],
  ["account page", "../app/account/page.tsx", ["email_send_logs", "newsletter_subscriptions", "user_alert_keywords", "user_preferences"]],
]) {
  test(`the signed-in ${name} starts its queries together`, async () => {
    const started = [];
    const supabase = { from: (table) => ({
      select() { return this; }, eq() { return this; }, order() { return this; }, maybeSingle() { return this; },
      then() { started.push(table); }, // never answers
    }) };
    const page = load(path, {
      "@/lib/supabase/server": { getPageAuth: async () => ({ supabase, user: { id: "reader" } }) },
      "@/lib/rss": { getNewsSnapshot: async () => ({ articles: [], feedStatus: null }) },
    });

    void page.default();
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(started.sort(), expected);
  });
}

test("the analytics page calls the analytics function directly, with no HTTP request", async () => {
  const calls = [];
  const { default: page } = load("../app/email-analytics/page.tsx", {
    "@/app/api/email-analytics/route": { GET: async (request) => {
      calls.push(new URL(request.url).searchParams.get("range"));
      return Response.json({ message: "fixture analytics failure" }, { status: 500 });
    } },
    "@/lib/supabase/server": { getPageAuth: async () => ({ user: { id: "reader" } }) },
  }, { fetch: () => assert.fail("no HTTP request") });

  const tree = await page({ searchParams: Promise.resolve({ range: "30" }) });

  assert.deepEqual(calls, ["30"]);
  assert.ok(find(tree, (node) => node === "fixture analytics failure"));
});

test("canonical, Open Graph and metadataBase URLs all follow the configured site URL", () => {
  const original = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = "https://preview.example/";

  try {
    const { metadata } = load("../app/layout.tsx", { "@/lib/seo": seo });
    const page = seo.buildPageMetadata({ description: "d", pathname: "/about", title: "t" });

    assert.equal(metadata.metadataBase.href, "https://preview.example/");
    assert.equal(metadata.openGraph.url, "https://preview.example");
    assert.equal(metadata.openGraph.images[0].url, "https://preview.example/og-image.png");
    assert.equal(metadata.twitter.images[0].url, "https://preview.example/twitter-image.png");
    assert.equal(page.alternates.canonical, "https://preview.example/about");
    assert.equal(page.openGraph.url, page.alternates.canonical);
  } finally {
    if (original === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = original;
  }
});

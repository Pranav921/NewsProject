// Byte breakdown of the homepage HTML (markup vs flight/RSC payload vs inline scripts,
// JSON-LD, CSS, and duplicate article content).
// Usage: node scripts/perf/html-breakdown.mjs <url-or-file> [out.json]
//   e.g. node scripts/perf/html-breakdown.mjs http://127.0.0.1:3200/ .next/performance/html-breakdown.json
// A URL is fetched once with no cookies. Prints a summary and writes JSON if a path is given.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";

const src = process.argv[2] ?? "http://127.0.0.1:3200/";
const html = /^https?:/.test(src) ? await (await fetch(src)).text() : readFileSync(src, "utf8");
const B = (s) => Buffer.byteLength(s);
const gz = (s) => gzipSync(Buffer.from(s)).length;
const br = (s) => brotliCompressSync(Buffer.from(s)).length;

// ---- top-level split
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((m) => ({ attrs: m[1], body: m[2], whole: m[0] }));
const flight = scripts.filter((s) => s.body.startsWith("self.__next_f.push"));
const jsonLd = scripts.filter((s) => /application\/ld\+json/.test(s.attrs));
const external = scripts.filter((s) => /\bsrc=/.test(s.attrs));
const otherInline = scripts.filter((s) => !flight.includes(s) && !jsonLd.includes(s) && !external.includes(s));
const styles = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]);
const headEnd = html.indexOf("</head>");
const head = html.slice(0, headEnd + 7);
let markup = html.slice(headEnd + 7);
for (const s of scripts) markup = markup.replace(s.whole, "");
for (const s of styles) markup = markup.replace(s, "");
const headNoScripts = scripts.reduce((h, s) => h.replace(s.whole, ""), head);

// ---- flight payload: decode the pushed strings
let flightText = "";
for (const s of flight) {
  const arg = s.body.slice("self.__next_f.push(".length, s.body.lastIndexOf(")"));
  try { const v = JSON.parse(arg); if (typeof v[1] === "string") flightText += v[1]; } catch { /* non-JSON push */ }
}
const artStart = flightText.indexOf('"articles":[[');
let artJson = null, articleRows = [];
if (artStart >= 0) {
  let depth = 0, i = artStart + '"articles":'.length;
  for (let j = i; j < flightText.length; j++) {
    const c = flightText[j];
    if (c === '"') { j++; while (flightText[j] !== '"') { if (flightText[j] === "\\") j++; j++; } continue; }
    if (c === "[") depth++; else if (c === "]") { depth--; if (depth === 0) { artJson = flightText.slice(i, j + 1); break; } }
  }
  try { articleRows = JSON.parse(artJson); } catch { articleRows = []; }
}
const fieldBytes = { title: 0, link: 0, source: 0, summary: 0, publishedAt: 0, imageUrl: 0, category: 0 };
const names = Object.keys(fieldBytes);
for (const row of articleRows) row.forEach((v, k) => { if (v != null) fieldBytes[names[k]] += B(JSON.stringify(v)); });

// ---- markup: mobile vs desktop card lists (balanced <div> matching from the container's open tag)
function elementAt(text, openIdx) {
  const tag = text.slice(openIdx + 1).match(/^(\w+)/)[1];
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "g"); re.lastIndex = openIdx; let depth = 0, m;
  while ((m = re.exec(text))) { if (m[0][1] === "/") { depth--; if (depth === 0) return text.slice(openIdx, m.index + m[0].length); } else depth++; }
  return text.slice(openIdx);
}
const mobileIdx = markup.indexOf('<div class="flex flex-col gap-3 md:hidden">');
const desktopIdx = markup.indexOf('<div class="hidden space-y-4 md:block">');
const mobileList = mobileIdx >= 0 ? elementAt(markup, mobileIdx) : "";
const desktopList = desktopIdx >= 0 ? elementAt(markup, desktopIdx) : "";
const articlesIn = (t) => [...t.matchAll(/<article\b/g)].map((m) => elementAt(t, m.index));
const mobileArticles = articlesIn(mobileList), desktopArticles = articlesIn(desktopList);
const avg = (xs) => xs.length ? Math.round(xs.reduce((a, b) => a + B(b), 0) / xs.length) : 0;
const classBytes = [...markup.matchAll(/ class="[^"]*"/g)].reduce((a, m) => a + B(m[0]), 0);
const svgBytes = [...markup.matchAll(/<svg\b[\s\S]*?<\/svg>/g)].reduce((a, m) => a + B(m[0]), 0);
const commentBytes = [...markup.matchAll(/<!-- -->|<!--\$-->|<!--\/\$-->/g)].reduce((a, m) => a + B(m[0]), 0);
// Duplicate content: article text present both in markup and in the flight rows.
let dupTextBytes = 0, renderedInMarkup = 0;
for (const row of articleRows) {
  const title = row[0];
  const esc = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
  const n = markup.split(esc).length - 1;
  if (n > 0) { renderedInMarkup++; dupTextBytes += n * (B(esc) + B(row[3] ?? "")); }
}

const out = {
  source: src, totalBytes: B(html), gzipBytes: gz(html), brotliBytes: br(html),
  parts: {
    headWithoutScripts: B(headNoScripts),
    inlineStyleTags: styles.reduce((a, s) => a + B(s), 0),
    markupBody: B(markup),
    flightScriptsInHtml: flight.reduce((a, s) => a + B(s.whole), 0),
    flightScriptCount: flight.length,
    jsonLd: jsonLd.reduce((a, s) => a + B(s.whole), 0),
    otherInlineScripts: otherInline.reduce((a, s) => a + B(s.whole), 0),
    externalScriptTags: external.reduce((a, s) => a + B(s.whole), 0),
  },
  flight: {
    decodedChars: flightText.length, decodedBytes: B(flightText), gzipBytes: gz(flightText),
    articleRows: articleRows.length, articleArrayBytes: artJson ? B(artJson) : 0, articleArrayGzip: artJson ? gz(artJson) : 0,
    articleFieldBytes: fieldBytes,
    nonArticleFlightBytes: B(flightText) - (artJson ? B(artJson) : 0),
    escapingOverheadBytes: flight.reduce((a, s) => a + B(s.whole), 0) - B(flightText),
  },
  markup: {
    mobileListBytes: B(mobileList), desktopListBytes: B(desktopList),
    mobileArticles: mobileArticles.length, desktopArticles: desktopArticles.length,
    avgMobileArticleBytes: avg(mobileArticles), avgDesktopArticleBytes: avg(desktopArticles),
    classAttributeBytes: classBytes, inlineSvgBytes: svgBytes, reactTextSeparatorBytes: commentBytes,
    articlesRenderedInMarkup: renderedInMarkup, duplicatedArticleTextBytes: dupTextBytes,
  },
};
console.log(JSON.stringify(out, null, 2));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out, null, 2));

// A/B probe for the recurring "[browser] A tree hydrated but some attributes ... caret-color" warning.
// Hypothesis: Playwright's screenshot (caret: "hide", its default) sets an inline
// `caret-color: transparent !important` on every input/textarea while it captures; if React is still
// hydrating at that moment, it reports the inline style as a server/client attribute mismatch.
// Procedure per trial: fresh context, goto / (domcontentloaded), then for 6 s either take full-page
// screenshots back to back with caret "hide" (Playwright default), the same with caret "initial", or
// take none; then wait for network idle and collect hydration-mismatch console messages.
// Usage (dev server from scripts/perf/dev-isolated.mjs running): node scripts/perf/hydration-caret-probe.mjs . [origin] [rounds]
import { createRequire } from "node:module";
import path from "node:path";

const [repo, origin = "http://127.0.0.1:3400", roundsArg = "3"] = process.argv.slice(2);
const require = createRequire(path.join(repo, "package.json"));
const { chromium } = require("playwright");

const browser = await chromium.launch({ channel: "chrome" }); // same browser as playwright.config.ts
const results = [];

async function trial(mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const mismatches = [];
  page.on("console", (message) => {
    const text = message.text();
    if (/hydrated but some attributes/i.test(text)) {
      mismatches.push({ caretColor: text.includes("caret-color"), elements: [...new Set(text.match(/<(input|textarea)\b/g) ?? [])] });
    }
  });
  await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
  const until = Date.now() + 6000;
  let shots = 0;
  while (Date.now() < until) {
    if (mode === "none") {
      await page.waitForTimeout(200);
    } else {
      await page.screenshot({ fullPage: true, animations: "disabled", caret: mode === "initial" ? "initial" : "hide" });
      shots += 1;
    }
  }
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await context.close();
  return { mode, shots, mismatches: mismatches.length, withCaretColor: mismatches.filter((m) => m.caretColor).length, elements: [...new Set(mismatches.flatMap((m) => m.elements))] };
}

// Warm the dev server's compile of / first, so every trial sees the same server.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${origin}/`, { waitUntil: "networkidle", timeout: 180_000 });
  await context.close();
}

for (let round = 0; round < Number(roundsArg); round += 1) {
  for (const mode of ["hide", "initial", "none"]) {
    const result = await trial(mode);
    results.push({ round: round + 1, ...result });
    console.log(JSON.stringify(results.at(-1)));
  }
}
await browser.close();

const summary = {};
for (const r of results) {
  summary[r.mode] ??= { trials: 0, trialsWithMismatch: 0, trialsWithCaretColorMismatch: 0, shots: 0 };
  const s = summary[r.mode];
  s.trials += 1;
  s.shots += r.shots;
  if (r.mismatches) s.trialsWithMismatch += 1;
  if (r.withCaretColor) s.trialsWithCaretColorMismatch += 1;
}
console.log(JSON.stringify({ summary }, null, 2));

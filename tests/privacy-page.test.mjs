import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/privacy/page.tsx", import.meta.url), "utf8");

test("privacy page names every outside company the code uses", () => {
  for (const company of ["Supabase", "Resend", "Vercel", "Upstash", "Sentry", "Anthropic"]) {
    assert.match(source, new RegExp(company), `${company} should be named`);
  }
});

test("privacy page mentions no third-party analytics provider", () => {
  assert.doesNotMatch(source, /plausible|google analytics|gtag|posthog|googletagmanager/i);
});

test("privacy page keeps the contact address", () => {
  assert.match(source, /mailto:latest@kicker\.news/);
});

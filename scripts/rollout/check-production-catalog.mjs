// Compares the catalog that scripts/rollout/production-compatibility.sql returns (a CSV export
// from the Supabase SQL Editor, or the raw JSON) with what the code needs:
//   node scripts/rollout/check-production-catalog.mjs <file>
// The table, column, unique-key and policy checks are `npm run schema:check`'s own
// (compareSchema). On top of them it checks the values the code writes against check
// constraints, and lists required columns without defaults and any triggers, for review.
import { readFileSync } from "node:fs";
import { compareSchema } from "../schema-check.mjs";

const file = process.argv[2];
if (!file) throw new Error("Usage: node scripts/rollout/check-production-catalog.mjs <exported file>");
let text = readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();
if (!text.startsWith("{")) {
  // CSV export: a header line, then one quoted cell with doubled quotes.
  const body = text.slice(text.indexOf("\n") + 1).trim();
  text = body.startsWith('"') ? body.slice(1, -1).replaceAll('""', '"') : body;
}
const catalog = JSON.parse(text);
const required = JSON.parse(readFileSync(new URL("../../e2e/supabase/required-schema.json", import.meta.url), "utf8"));

const results = compareSchema(required, catalog);
const failed = results.filter((result) => !result.ok);
console.log(`Required schema: ${results.length - failed.length} of ${results.length} checks pass.`);
for (const result of failed) console.log(`  MISSING ${result.name}: found ${result.found} (used by ${result.usedBy.join(", ")})`);

// Values the code writes, which a check constraint on that column must allow.
const WRITTEN = {
  "newsletter_subscriptions.frequency": ["daily", "weekly"],
  "newsletter_subscriptions.email_format": ["standard", "compact"],
  "newsletter_subscriptions.article_mode": ["personalized", "all_missed"],
  "newsletter_subscriptions.sort_order": ["default", "category"],
  "email_send_logs.status": ["sent", "failed", "skipped"],
  "saved_articles.category": ["general", "technology", "business", "politics", "science", "health", "environment", "sports", "entertainment", "education"],
};
let valueProblems = 0;
for (const [key, values] of Object.entries(WRITTEN)) {
  const [table, column] = key.split(".");
  // Only allowed-value lists ("column = ANY (ARRAY[...])"), not checks that merely mention the column.
  const valueList = new RegExp(`\\b${column}\\)?\\s*=\\s*ANY\\s*\\(\\s*\\(?ARRAY\\[`);
  const checks = catalog.checks.filter((check) => check.table_name === table && check.definition.startsWith("CHECK") && valueList.test(check.definition));
  for (const check of checks) {
    const missing = values.filter((value) => !check.definition.includes(`'${value}'`));
    if (missing.length) {
      valueProblems += 1;
      console.log(`  REJECTS ${key}: ${check.conname} does not allow ${missing.join(", ")}`);
    }
  }
}
console.log(valueProblems ? `Allowed values: ${valueProblems} problem(s).` : "Allowed values: every value the code writes is allowed.");

const tables = new Set(Object.keys(required.tables));
const strict = catalog.columns.filter((c) => tables.has(c.table_name) && c.is_nullable === "NO" && c.column_default === null);
console.log(`Required columns without a default (the code must always supply them): ${strict.map((c) => `${c.table_name}.${c.column_name}`).join(", ") || "none"}`);
console.log(`Foreign keys and other checks: ${catalog.checks.filter((c) => tables.has(c.table_name)).map((c) => `${c.table_name}.${c.conname}${c.convalidated ? "" : " (not validated)"}`).join(", ") || "none"}`);
console.log(`Triggers on public and auth tables: ${catalog.triggers.map((t) => `${t.table_schema}.${t.table_name}: ${t.trigger} -> ${t.function}`).join("; ") || "none"}`);
console.log(`Functions in public: ${catalog.functions.map((f) => `${f.proname}(${f.args})${f.security_definer ? " [security definer]" : ""}`).join(", ") || "none"}`);
const lengthLimits = catalog.checks.some((c) => c.conname === "saved_articles_length_limits");
console.log(`Optional migration 20261213 (saved-article length limits): ${lengthLimits ? "already applied" : "not applied (optional; the code already caps these fields)"}`);
const tracking = catalog.columns.filter((c) => ["email_open_events", "email_click_events"].includes(c.table_name) && ["ip_address", "user_agent"].includes(c.column_name));
console.log(`Email-event IP and user-agent columns: ${tracking.map((c) => `${c.table_name}.${c.column_name} ${c.is_nullable === "YES" ? "nullable" : "NOT NULL"}`).join(", ") || "none"}`);
process.exitCode = failed.length || valueProblems ? 1 : 0;

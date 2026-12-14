// Hands-on local development journey against `npm run dev` (http://localhost:3000) and
// Mailpit. Prints no password, key or emailed link. Usage: node journey.mjs <repo> <outdir>
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const [repo, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { chromium, expect } = createRequire(path.join(repo, "package.json"))("@playwright/test");

const BASE = "http://localhost:3000";
const MAIL = "http://127.0.0.1:55424/api/v1";
const email = `kicker-local+closeout${Date.now().toString(36)}@example.com`;
const passwords = [randomUUID(), randomUUID()];
const results = [];
const browserHosts = new Map();

async function mailpit(pathname) {
  const response = await fetch(`${MAIL}${pathname}`);
  if (!response.ok) throw new Error(`Mailpit ${response.status}`);
  return response.json();
}
async function messagesTo(address) {
  const { messages } = await mailpit("/messages?limit=200");
  return messages.filter((message) => message.To.some((to) => to.Address === address));
}
async function waitForMessage(address, test, label) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    for (const summary of await messagesTo(address)) {
      const full = await mailpit(`/message/${summary.ID}`);
      if (test(full)) return full;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`No ${label} email arrived in Mailpit within 90 s`);
}
const hrefs = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));

async function step(id, title, run) {
  const started = Date.now();
  try {
    const detail = await run();
    results.push({ id, title, ok: true, seconds: (Date.now() - started) / 1000, ...(detail ? { detail } : {}) });
    console.log(`PASS ${id} ${title}${detail ? ` - ${JSON.stringify(detail)}` : ""}`);
  } catch (error) {
    results.push({ id, title, ok: false, error: String(error?.message ?? error).slice(0, 400) });
    console.log(`FAIL ${id} ${title} - ${String(error?.message ?? error).slice(0, 400)}`);
    throw error;
  }
}

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on("request", (request) => {
  const { host } = new URL(request.url());
  browserHosts.set(host, (browserHosts.get(host) ?? 0) + 1);
});
const panel = page.locator("#public-auth-panel");
const visibleButton = (name) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const accountLink = page.getByRole("link", { name: "Account settings" }).filter({ visible: true });
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
let unsubscribeUrl = "";

try {
  await step("01-register", "Register a disposable account in the sign-up panel", async () => {
    await page.goto(`${BASE}/#public-auth-panel-signup`, { timeout: 180_000 });
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 120_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(passwords[0]);
    await panel.locator('button[type="submit"]').click();
    await expect(panel.getByText("Check your email to confirm your account.")).toBeVisible({ timeout: 60_000 });
    return { address: email.replace(/\+.*@/, "+…@") };
  });

  await step("02-confirm", "Open the confirmation email from Mailpit, press the button, land signed in", async () => {
    const message = await waitForMessage(email, (m) => hrefs(m.HTML).some((h) => h.includes("type=signup")), "confirmation");
    const link = hrefs(message.HTML).find((h) => h.includes("type=signup"));
    await page.goto(link, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    const landed = new URL(page.url());
    await shot("02-confirm-page");
    await page.locator('main button[type="submit"]').click();
    await expect(page.getByRole("status").filter({ hasText: "Email confirmed" })).toBeVisible({ timeout: 60_000 });
    await expect(accountLink).toBeVisible({ timeout: 30_000 });
    const cookies = (await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name));
    return { subject: message.Subject, landedOn: landed.pathname, authCookies: cookies.length, secureOnHttp: cookies.some((c) => c.secure) };
  });

  await step("03-sign-in", "Sign out, then sign in with the password", async () => {
    await page.goto(BASE);
    await visibleButton("Sign out").click();
    await expect(visibleButton("Sign in").first()).toBeVisible({ timeout: 30_000 });
    await page.goto("about:blank");
    await page.goto(`${BASE}/#public-auth-panel-login`);
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 60_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(passwords[0]);
    await panel.locator('button[type="submit"]').click();
    await expect(accountLink).toBeVisible({ timeout: 60_000 });
  });

  await step("04-subscribe", "Subscribe to the Daily newsletter on /newsletter", async () => {
    await page.goto(`${BASE}/newsletter`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Frequency").selectOption("daily");
    await page.getByRole("button", { name: "Join newsletter" }).click();
    await expect(page.getByRole("heading", { name: "You are subscribed to the Kicker News newsletter." })).toBeVisible({ timeout: 60_000 });
    await shot("04-subscribed");
  });

  await step("05-newsletter", "npm run local:newsletter -- --reset, then read the captured email in Mailpit", async () => {
    const output = execSync("npm run local:newsletter -- --reset", { cwd: repo, encoding: "utf8", timeout: 240_000 });
    writeFileSync(path.join(out, "local-newsletter.txt"), output);
    const message = await waitForMessage(email, (m) => /Kicker News (Daily|Weekly)/.test(m.Subject), "newsletter");
    const headers = await mailpit(`/message/${message.ID}/headers`);
    unsubscribeUrl = (headers["List-Unsubscribe"]?.[0] ?? "").replace(/^<|>$/g, "");
    const storyLinks = hrefs(message.HTML).filter((h) => h.includes("/api/newsletter/click") || h.includes("/api/email-click")).length;
    writeFileSync(path.join(out, "05-newsletter.html"), message.HTML);
    return { subject: message.Subject, storyLinks, unsubscribeHost: unsubscribeUrl ? new URL(unsubscribeUrl).host : null, scriptSaid: output.trim().split("\n").slice(-3).join(" | ") };
  });

  await step("06-preferences", "Change preferences on the account page; they persist after a reload", async () => {
    await page.goto(`${BASE}/account#newsletter`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    const settings = page.locator("#newsletter");
    await settings.getByLabel("Preferred frequency").selectOption("weekly");
    await settings.getByLabel("Email format").selectOption("compact");
    await settings.getByRole("button", { name: "Save newsletter settings" }).click();
    await expect(settings.getByText("Newsletter settings updated.")).toBeVisible({ timeout: 60_000 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(settings.getByLabel("Preferred frequency")).toHaveValue("weekly");
    await expect(settings.getByLabel("Email format")).toHaveValue("compact");
    await shot("06-preferences-saved");
  });

  await step("07-unsubscribe", "Unsubscribe with the email's own unsubscribe link", async () => {
    if (!unsubscribeUrl) throw new Error("The newsletter had no List-Unsubscribe link");
    await page.goto(unsubscribeUrl);
    await expect(page.getByRole("heading", { name: "Unsubscribe from Kicker News emails?" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Unsubscribe", exact: true }).click();
    await expect(page.getByRole("heading", { name: "You have been unsubscribed" })).toBeVisible({ timeout: 60_000 });
    await shot("07-unsubscribed");
    await page.goto(`${BASE}/account#newsletter`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#newsletter").getByLabel("Receive newsletter emails")).not.toBeChecked();
  });

  await step("08-reset", "Password reset: the new-password page says which account it is for", async () => {
    await page.goto(BASE);
    await visibleButton("Sign out").click();
    await expect(visibleButton("Sign in").first()).toBeVisible({ timeout: 30_000 });
    await page.goto("about:blank");
    await page.goto(`${BASE}/#public-auth-panel-login`);
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 60_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByRole("button", { name: "Forgot password?" }).click();
    await expect(panel.getByText("If an account exists for that email, we've sent a reset link.")).toBeVisible({ timeout: 60_000 });
    const message = await waitForMessage(email, (m) => hrefs(m.HTML).some((h) => h.includes("type=recovery")), "reset");
    await page.goto(hrefs(message.HTML).find((h) => h.includes("type=recovery")), { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.locator('main button[type="submit"]').click();
    await expect(page).toHaveURL(/\/account\/update-password/, { timeout: 60_000 });
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Not your account? Sign out" })).toBeVisible();
    await shot("08-update-password");
    await expect(page.getByRole("button", { name: "Set new password" })).toBeEnabled({ timeout: 60_000 });
    await page.getByLabel(/^New password/).fill(passwords[1]);
    await page.getByLabel("Confirm new password").fill(passwords[1]);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Your password has been updated.")).toBeVisible({ timeout: 60_000 });
  });
} finally {
  writeFileSync(
    path.join(out, "journey-result.json"),
    JSON.stringify({ address: email, results, browserHosts: Object.fromEntries(browserHosts) }, null, 2),
  );
  console.log(`ADDRESS ${email}`);
  console.log(`BROWSER HOSTS ${JSON.stringify(Object.fromEntries(browserHosts))}`);
  await browser.close();
}

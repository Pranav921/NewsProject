import { randomUUID } from "node:crypto";
import { identityRecords, mailpitMessages, removeIdentity, testIdentity } from "./helpers";
import { expect, test } from "./test";

/** The newest Supabase Auth link of one type sent to the address. */
async function emailedLink(address: string, type: "signup" | "recovery") {
  let link = "";
  await expect
    .poll(async () => {
      const links = (await mailpitMessages(address)).map((message) =>
        (message.HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1] ?? "").replaceAll("&amp;", "&"),
      );
      link = links.find((candidate) => candidate.includes(`type=${type}`)) ?? "";
      return link;
    }, { timeout: 30_000 })
    .not.toBe("");
  return link;
}

test("a reader signs up, confirms, resets the password and signs back in", async ({ page }) => {
  // The dev server compiles each route on first use.
  test.setTimeout(300_000);
  const email = testIdentity("auth");
  const panel = page.locator("#public-auth-panel");
  const visibleButton = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
  const accountLink = page.getByRole("link", { name: "Account settings" }).filter({ visible: true });

  async function signOut() {
    await visibleButton("Sign out").click();
    await expect(visibleButton("Sign in").first()).toBeVisible({ timeout: 30_000 });
  }

  // A form submitted natively would put the password in the address.
  const requestedUrls: string[] = [];
  page.on("request", (request) => requestedUrls.push(request.url()));

  try {
    await page.goto("/#public-auth-panel-signup");
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 30_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(randomUUID());
    await panel.locator('button[type="submit"]').click();
    await expect(panel.getByText("Check your email to confirm your account.")).toBeVisible({ timeout: 30_000 });

    // The link the production email template sends, built from the same one-time token.
    const token = new URL(await emailedLink(email, "signup")).searchParams.get("token");
    const confirmation = `/auth/confirm?token_hash=${token}&type=email`;
    // A mail scanner opens it first, which must leave it usable.
    for (const method of ["GET", "HEAD"]) {
      const scanned = await page.request.fetch(confirmation, { method, maxRedirects: 0 });
      expect(scanned.status()).toBe(200);
      expect(scanned.headers()["set-cookie"]).toBeUndefined();
    }
    await page.goto(confirmation);
    await visibleButton("Confirm your email").click();
    await expect(page.getByRole("status").filter({ hasText: "Email confirmed" })).toBeVisible({ timeout: 30_000 });
    await expect(accountLink).toBeVisible();
    await page.goto("/account");
    await expect(page.getByRole("link", { name: "contact support" })).toHaveAttribute(
      "href",
      "mailto:latest@kicker.news?subject=Account%20deletion%20or%20data%20export%20request",
    );
    await page.goto("/");
    await signOut();

    await page.goto("/#public-auth-panel-login");
    await panel.getByLabel("Email address").fill(email);
    await panel.getByRole("button", { name: "Forgot password?" }).click();
    await expect(panel.getByText("If an account exists for that email, we've sent a reset link.")).toBeVisible({ timeout: 30_000 });

    const password = randomUUID();
    // The default template's link comes back with a code.
    await page.goto(await emailedLink(email, "recovery"));
    await visibleButton("Continue").click();
    await expect(page).toHaveURL(/\/account\/update-password/, { timeout: 30_000 });
    // Enabled once the form has hydrated; typing before then would not reach it.
    await expect(page.getByRole("button", { name: "Set new password" })).toBeEnabled({ timeout: 30_000 });
    await page.getByLabel(/^New password/).fill(password);
    await page.getByLabel("Confirm new password").fill(password);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Your password has been updated.")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("link", { name: "Continue to Kicker News" }).click();
    await signOut();

    // Opening sign-in fetches the Supabase client that signed-out pages leave out.
    // Leave first: from "/" only the hash would change, and this document already has the client.
    await page.goto("about:blank");
    const supabaseClient = page.waitForResponse(
      async (response) =>
        response.request().resourceType() === "script" &&
        (await response.text().catch(() => "")).includes("supabase-ssr/"),
      { timeout: 60_000 },
    );
    await page.goto("/#public-auth-panel-login");
    await supabaseClient;
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(password);
    await panel.getByLabel("Password").press("Enter");
    await expect(accountLink).toBeFocused({ timeout: 30_000 });
    expect(requestedUrls.filter((url) => url.includes("password="))).toEqual([]);
  } finally {
    await removeIdentity(email);
  }

  expect((await identityRecords(email)).userIds).toEqual([]);
});

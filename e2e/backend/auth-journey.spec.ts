import { randomUUID } from "node:crypto";
import { identityRecords, mailpitMessages, removeIdentity, testIdentity } from "./helpers";
import { expect, test } from "./test";

/** The newest Supabase Auth link of one type sent to the address, other than `used`. */
async function emailedLink(address: string, type: "signup" | "recovery", used = "") {
  let link = "";
  await expect
    .poll(async () => {
      const links = (await mailpitMessages(address)).map((message) =>
        (message.HTML.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1] ?? "").replaceAll("&amp;", "&"),
      );
      link = links.find((candidate) => candidate !== used && candidate.includes(`type=${type}`)) ?? "";
      return link;
    }, { timeout: 30_000 })
    .not.toBe("");
  return link;
}

test("the email-link button is sent once, and works again on a restored page", async ({ page }) => {
  test.setTimeout(120_000);
  let posts = 0;
  let sent = { url: "", body: "" };
  // 204 leaves the reader on the page, as a slow response would.
  await page.route("**/auth/confirm/verify**", (route) => {
    posts++;
    sent = { url: route.request().url(), body: route.request().postData() ?? "" };
    return route.fulfill({ status: 204 });
  });
  await page.goto("/auth/confirm?token_hash=unused&type=email");
  await page.waitForLoadState("networkidle");
  const button = page.locator('main button[type="submit"]');
  // Stops Firefox restoring the disabled state on reload.
  await expect(button).toHaveAttribute("autocomplete", "off");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button).toHaveText("Please wait...");
  await page.keyboard.press("Enter");
  await button.click({ force: true });
  expect(posts).toBe(1);
  // The token travels in the body, so it is not logged with the POST's URL.
  expect(new URL(sent.url).search).toBe("");
  expect(Object.fromEntries(new URLSearchParams(sent.body))).toEqual({ token_hash: "unused", type: "email", next: "/" });

  // What the browser fires when Back restores the page from its cache.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Confirm your email");
});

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
    const firstPassword = randomUUID();
    await panel.getByLabel("Password").fill(firstPassword);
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
    // A click before hydration would not be guarded.
    await page.waitForLoadState("networkidle");
    // Held for a moment, so the second click lands while the first POST is in flight.
    await page.route("**/auth/confirm/verify**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.fallback();
    });
    const confirmPosts = () =>
      requestedUrls.filter((url) => new URL(url).pathname === "/auth/confirm/verify").length;
    await visibleButton("Confirm your email").dblclick();
    await expect(page.getByRole("status").filter({ hasText: "Email confirmed" })).toBeVisible({ timeout: 30_000 });
    expect(confirmPosts()).toBe(1);
    await page.unroute("**/auth/confirm/verify**");
    await expect(accountLink).toBeVisible();
    await page.goto("/account");
    await expect(page.getByRole("link", { name: "contact support" })).toHaveAttribute(
      "href",
      "mailto:latest@kicker.news?subject=Account%20deletion%20or%20data%20export%20request",
    );
    await page.goto("/");
    await signOut();

    // Asks for a reset link, opens it and stops at the new-password form.
    async function openResetLink(used?: string) {
      await page.goto("/#public-auth-panel-login");
      await panel.getByLabel("Email address").fill(email);
      await panel.getByRole("button", { name: "Forgot password?" }).click();
      await expect(panel.getByText("If an account exists for that email, we've sent a reset link.")).toBeVisible({ timeout: 30_000 });

      // The default template's link comes back with a code.
      const link = await emailedLink(email, "recovery", used);
      await page.goto(link);
      await visibleButton("Continue").click();
      await expect(page).toHaveURL(/\/account\/update-password/, { timeout: 30_000 });
      await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
      // Enabled once the form has hydrated; typing before then would not reach it.
      await expect(page.getByRole("button", { name: "Set new password" })).toBeEnabled({ timeout: 30_000 });
      return link;
    }

    // Someone else's account, say: signing out from the form leaves its password alone.
    const firstLink = await openResetLink();
    await page.getByRole("button", { name: "Not your account? Sign out" }).click();
    await expect(page).toHaveURL(/#public-auth-panel-login/, { timeout: 30_000 });
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 30_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(firstPassword);
    await panel.getByLabel("Password").press("Enter");
    await expect(accountLink).toBeVisible({ timeout: 30_000 });
    await signOut();

    const password = randomUUID();
    await openResetLink(firstLink);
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

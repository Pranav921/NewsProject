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
    await visibleButton("Log out").click();
    await expect(visibleButton("Log in").first()).toBeVisible({ timeout: 30_000 });
  }

  try {
    await page.goto("/#public-auth-panel-signup");
    await expect(panel.getByLabel("Email address")).toBeFocused({ timeout: 30_000 });
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(randomUUID());
    await panel.locator('button[type="submit"]').click();
    await expect(panel.getByText("Check your email to confirm your account.")).toBeVisible({ timeout: 30_000 });

    await page.goto(await emailedLink(email, "signup"));
    await expect(page.getByRole("status").filter({ hasText: "Email confirmed" })).toBeVisible({ timeout: 30_000 });
    await expect(accountLink).toBeVisible();
    await signOut();

    await page.goto("/#public-auth-panel-login");
    await panel.getByLabel("Email address").fill(email);
    await panel.getByRole("button", { name: "Forgot password?" }).click();
    await expect(panel.getByText("If an account exists for that email, we've sent a reset link.")).toBeVisible({ timeout: 30_000 });

    const password = randomUUID();
    await page.goto(await emailedLink(email, "recovery"));
    await expect(page).toHaveURL(/\/account\/update-password/, { timeout: 30_000 });
    await page.getByLabel(/^New password/).fill(password);
    await page.getByLabel("Confirm new password").fill(password);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Your password has been updated.")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("link", { name: "Continue to Kicker News" }).click();
    await signOut();

    await page.goto("/#public-auth-panel-login");
    await panel.getByLabel("Email address").fill(email);
    await panel.getByLabel("Password").fill(password);
    await panel.getByLabel("Password").press("Enter");
    await expect(accountLink).toBeFocused({ timeout: 30_000 });
  } finally {
    await removeIdentity(email);
  }

  expect((await identityRecords(email)).userIds).toEqual([]);
});

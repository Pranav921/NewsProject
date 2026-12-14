import { randomUUID } from "node:crypto";
import { createConfirmedUser, identityRecords, removeIdentity, testIdentity } from "./helpers";
import { expect, test } from "./test";

test("a confirmed user signs in through the UI and is cleaned up", async ({ page }) => {
  const email = testIdentity();
  const password = randomUUID();
  await createConfirmedUser(email, password);

  await page.goto("/#public-auth-panel-login");
  // The panel renders only after hydration, so input is not lost.
  const panel = page.locator("#public-auth-panel");
  await panel.getByLabel("Email address").fill(email);
  await panel.getByLabel("Password").fill(password);
  // The first "Sign in" is the mode tab; the last submits.
  await panel.getByRole("button", { name: "Sign in", exact: true }).last().click();

  await expect(page.getByRole("button", { name: "Sign out" }).filter({ visible: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("link", { name: "Account settings" }).filter({ visible: true })).toBeVisible();

  await removeIdentity(email);
  expect((await identityRecords(email)).userIds).toEqual([]);
});

import AxeBuilder from "@axe-core/playwright";
import type { Locator } from "@playwright/test";
import { axeViolations, expect, openHome, test, undersizedTargets } from "./support/test";

// Violations that already exist, each tracked in docs/readiness/AUDIT_LEDGER.md.
// Remove an entry when its ledger item is fixed. Do not add one without a ledger entry.
const KNOWN_VIOLATIONS = new Set<string>();

// Best-practice rules, so the WCAG tag run above does not include them.
const STRUCTURE_RULES = [
  "empty-heading",
  "heading-order",
  "landmark-banner-is-top-level",
  "landmark-contentinfo-is-top-level",
  "landmark-main-is-top-level",
  "landmark-no-duplicate-banner",
  "landmark-no-duplicate-contentinfo",
  "landmark-no-duplicate-main",
  "landmark-one-main",
  "landmark-unique",
  "page-has-heading-one",
  "region",
];

const NOT_FOUND = "/no-such-page";

for (const width of [390, 1440]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the open auth panel has no serious or critical violations", async ({ page }) => {
      await page.goto("/#public-auth-panel-login");
      await expect(page.locator("#public-auth-panel").getByLabel("Email address")).toBeFocused();

      const serious = (await axeViolations(page, "#public-auth-panel"))
        .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
        .map((violation) => ({ id: violation.id, targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")) }));

      expect(serious).toEqual([]);
    });

    for (const route of ["/", "/newsletter", "/privacy", "/advertise", "/contact", NOT_FOUND]) {
      test(`${route} has no accessibility violations`, async ({ page }) => {
        // Entrance animations would be measured part-way through their fade.
        await page.emulateMedia({ reducedMotion: "reduce" });
        if (route === "/") await openHome(page);
        else await page.goto(route);
        await expect(page.locator("main")).toBeVisible();

        const structure = await new AxeBuilder({ page }).withRules(STRUCTURE_RULES).exclude("nextjs-portal").analyze();
        const unexpected = [...(await axeViolations(page)), ...structure.violations]
          .filter((violation) => !KNOWN_VIOLATIONS.has(violation.id))
          .map((violation) => ({ id: violation.id, targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")) }));

        expect(unexpected).toEqual([]);
        await expect(page.locator("h1")).toHaveCount(1);
      });
    }
  });
}

test("an unknown address shows the branded 404 with a way home", async ({ page }) => {
  const response = await page.goto(NOT_FOUND);

  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to the homepage" }).click();
  await expect(page).toHaveURL("/");
});

test("phone controls have 44px hit areas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const cards = page.locator("article").filter({ visible: true });

  const { measured, undersized } = await undersizedTargets(page, [
    page.locator("header"),
    page.locator("section").filter({ has: page.getByRole("search") }),
    ...[0, 1, 2, 3, 4].map((index) => cards.nth(index)),
    page.getByRole("button", { name: "Show more stories" }).locator(".."),
    page.locator("footer"),
    // Matches nothing unless a sponsor is configured.
    page.locator("aside").filter({ hasText: "sponsorships available" }),
  ]);

  expect(measured).toBeGreaterThan(25);
  expect(undersized).toEqual([]);

  await page.goto("/#public-auth-panel-login");
  const panel = page.locator("#public-auth-panel");
  await expect(panel.getByLabel("Email address")).toBeFocused();
  // The parent of the two tabs, which are the panel's only toggle buttons.
  const tabs = await undersizedTargets(page, [panel.locator("button[aria-pressed]").locator("..")]);

  expect(tabs.measured).toBe(2);
  expect(tabs.undersized).toEqual([]);
});

// axe's colour-contrast rule does not look at placeholders.
function placeholderContrast(field: Locator) {
  return field.evaluate((element) => {
    const style = getComputedStyle(element);
    let color = getComputedStyle(element, "::placeholder").color;
    // A browser without pseudo-element support answers with nothing or the field's own colour.
    if (!color || color === style.color) {
      const rule = [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .findLast((entry): entry is CSSStyleRule => entry instanceof CSSStyleRule && entry.selectorText === "::placeholder");
      const probe = document.body.appendChild(document.createElement("span"));
      probe.style.color = rule?.style.color ?? "transparent";
      color = getComputedStyle(probe).color;
      probe.remove();
    }

    // Painted on a canvas so that any CSS colour syntax (rgb, oklch) ends up as sRGB.
    const context = document.createElement("canvas").getContext("2d")!;
    const luminance = (...layers: string[]) => {
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const background = luminance(style.backgroundColor);
    const text = luminance(style.backgroundColor, color);
    return (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05);
  });
}

test("phone placeholders reach 4.5:1 against their field", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  expect(await placeholderContrast(page.locator("#article-search"))).toBeGreaterThanOrEqual(4.5);

  await page.goto("/#public-auth-panel-login");
  const email = page.locator("#public-auth-panel").getByLabel("Email address");
  await expect(email).toBeVisible();
  expect(await placeholderContrast(email)).toBeGreaterThanOrEqual(4.5);
});

test("reduced motion stops animation, transitions and smooth scrolling",async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openHome(page);

  const moving = await page.evaluate(() =>
    [...document.querySelectorAll("*")].filter((element) =>
      [null, "::before", "::after"].some((pseudo) => {
        const style = getComputedStyle(element, pseudo);
        return style.animationName !== "none" || parseFloat(style.transitionDuration) > 0 || style.scrollBehavior === "smooth";
      }),
    ).length,
  );

  expect(moving).toBe(0);
  await expect(page.getByRole("button", { name: "Refresh news" }).filter({ visible: true })).toBeVisible();
});

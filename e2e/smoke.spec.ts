import { expect, fixture, openHome, showNonBreakingLead, storyCount, test } from "./support/test";

const LEAD = fixture.articles.find((article) => article.title.startsWith("Breaking:"))!;
const LEAD_TITLE = LEAD.title;

let errors: string[] = [];

test.beforeEach(({ page }) => {
  errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
});

test.afterEach(() => {
  expect(errors, "console errors and page errors").toEqual([]);
});

test("homepage renders the fixture lead and cards", async ({ page }) => {
  await openHome(page);

  const cards = page.locator("article").filter({ visible: true });
  await expect(cards.first()).toContainText(LEAD_TITLE);
  await expect(cards).toHaveCount(30);
  await expect(page.getByText("Showing 30 of 60 stories")).toBeVisible();
  await expect(storyCount(page)).toHaveText(/^60 stories/);
});

test("the served page lists each story once, for every width", async ({ request }) => {
  const html = await (await request.get("/")).text();

  expect(html.match(/<article[\s>]/g)).toHaveLength(30);
});

test("a signed-out load fetches no Supabase client until sign-in is opened", async ({ page }) => {
  const scripts: Promise<string>[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") scripts.push(response.text().catch(() => ""));
  });
  // @supabase/ssr names itself in a request header, which survives minification.
  const hasSupabaseClient = async () => (await Promise.all(scripts)).some((body) => body.includes("supabase-ssr/"));

  await openHome(page);
  await page.waitForLoadState("networkidle");
  expect(scripts.length).toBeGreaterThan(0);
  expect(await hasSupabaseClient()).toBe(false);

  await page.evaluate(() => { window.location.hash = "#public-auth-panel-login"; });
  await expect.poll(hasSupabaseClient, { timeout: 30_000 }).toBe(true);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`page weight at ${viewport.width}px`, () => {
    // A dense screen is the case that would ask for the largest logo.
    test.use({ viewport, deviceScaleFactor: 3 });

    test("small logo, lead image only where it shows, no layout shift", async ({ page, isMobile }) => {
      test.skip(isMobile, "Sets its own widths, so the desktop project covers it.");
      const requested: URL[] = [];
      page.on("request", (request) => requested.push(new URL(request.url())));
      await page.addInitScript(() => {
        const state = window as unknown as { shift: number };
        state.shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
            if (!entry.hadRecentInput) state.shift += entry.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      });

      await page.goto("/");
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.01);
      await page.locator("footer").scrollIntoViewIfNeeded();
      await page.waitForLoadState("networkidle");

      const logoWidths = requested
        .filter((url) => url.pathname === "/_next/image" && url.searchParams.get("url") === "/logo-icon.png")
        .map((url) => Number(url.searchParams.get("w")));
      expect(logoWidths.length).toBeGreaterThan(0);
      expect(Math.max(...logoWidths)).toBeLessThanOrEqual(96);
      expect(requested.filter((url) => url.pathname === "/logo-icon.png")).toEqual([]);

      const leadRequests = requested.filter((url) => url.pathname === "/og-image.png");
      if (viewport.width < 1024) {
        expect(leadRequests).toEqual([]);
        return;
      }
      expect([...new Set(leadRequests.map((url) => url.searchParams.get("width")))]).toEqual(["960"]);
      const image = page.getByRole("img", { name: LEAD_TITLE }).filter({ visible: true });
      await expect(image).toHaveAttribute("loading", "eager");
      await expect(image).toHaveAttribute("fetchpriority", "high");
    });
  });
}

test("pages and API responses carry the security headers", async ({ request }) => {
  for (const path of ["/", "/api/news"]) {
    const response = await request.get(path);

    expect(response.status(), path).toBe(200);
    expect(response.headers(), path).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
      "x-frame-options": "DENY",
    });
  }
});

test("share buttons are named after their headline", async ({ page }) => {
  await openHome(page);
  const cards = page.locator("article").filter({ visible: true });
  const cardTitle = fixture.articles[0].title;

  await expect(cards.first().getByRole("button", { name: `Share: ${LEAD_TITLE}`, exact: true })).toBeVisible();
  await expect(
    cards.filter({ hasText: cardTitle }).getByRole("button", { name: `Share: ${cardTitle}`, exact: true }),
  ).toBeVisible();
});

test("the lead headline is clickable below the desktop layout",async ({ page, isMobile }) => {
  test.skip(isMobile, "Sets its own widths, so the desktop project covers it.");
  await openHome(page);
  const headline = page.getByRole("link", { name: `Open article: ${LEAD_TITLE}` }).filter({ visible: true });

  for (const width of [640, 768, 820, 1000]) {
    await page.setViewportSize({ width, height: 900 });
    await headline.scrollIntoViewIfNeeded();
    const hitHref = await headline.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2)?.closest("a")?.getAttribute("href");
    });
    expect(hitHref, `link under the headline centre at ${width}px`).toBe(LEAD.link);
  }
});

test("the lead has a visible Read article link below the desktop layout", async ({ page, isMobile }) => {
  test.skip(isMobile, "Sets its own widths, so the desktop project covers it.");
  await openHome(page);
  const link = page.getByRole("link", { name: `Read article: ${LEAD_TITLE}`, exact: true }).filter({ visible: true });

  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(link, `link at ${width}px`).toBeVisible();
    await expect(link).toHaveAttribute("href", LEAD.link);
    await expect(link).toHaveAttribute("target", "_blank");
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test("a lead that is not breaking has a full-size Read article action on phones", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const lead = await showNonBreakingLead(page);

  // The phone row, not the dark lead card.
  await expect(lead.locator(".story-card")).toBeVisible();
  const link = lead.getByRole("link", { name: /^Read original article:/ }).filter({ visible: true });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // The row states its time once, in the rail.
  await expect(lead.locator("time").filter({ visible: true })).toHaveCount(1);
});

test("phone rows keep source, category and coverage on one line, with the subscription badge", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);

  const row = page
    .locator("article")
    .filter({ visible: true })
    .filter({ hasText: "Central bank holds rates steady" });
  const middle = async (text: string) => {
    const box = (await row.getByText(text, { exact: true }).boundingBox())!;
    return box.y + box.height / 2;
  };
  await expect(row.getByLabel("Subscription required to read this article")).toBeVisible();
  expect(Math.abs((await middle("World News")) - (await middle("The New York Times")))).toBeLessThan(4);

  // Every row: the meta line's labels share one line. Only the badge may sit below it.
  const spreads = await page.locator(".story-meta > div").filter({ visible: true }).evaluateAll((metas) =>
    metas.map((meta) => {
      const middles = Array.from(meta.querySelectorAll<HTMLElement>(":scope > span"))
        .filter((label) => label.offsetParent && !label.querySelector("[aria-label]"))
        .map((label) => label.getBoundingClientRect())
        .map((box) => box.top + box.height / 2);
      return Math.max(...middles) - Math.min(...middles);
    }),
  );
  expect(spreads.length).toBeGreaterThan(1);
  expect(Math.max(...spreads)).toBeLessThan(4);
});

test("advertising is a mail link and an address, with no form", async ({ page }) => {
  await page.goto("/advertise");
  const main = page.locator("main");

  await expect(page.locator("form")).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Email latest@kicker.news" })).toHaveAttribute(
    "href",
    /^mailto:latest@kicker\.news\?subject=Advertising%20inquiry&body=Company/,
  );
  await expect(main.getByText("latest@kicker.news", { exact: true })).toBeVisible();
  await expect(main).not.toContainText(/\b(sent|submitted|thanks)\b/i);
  await page.waitForLoadState("networkidle");
});

test("the share menu works from the keyboard and reports a failed copy", async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
  });
  const lead = page.locator("article").filter({ visible: true }).first();
  const trigger = lead.getByRole("button", { name: `Share: ${LEAD_TITLE}`, exact: true });
  const menu = page.getByRole("menu", { name: "Share options" });
  const items = menu.getByRole("menuitem");

  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("menuitem", { name: "Copy article link" }).click();
  await expect(page.getByText("Couldn't copy link")).toBeVisible();
  await expect(trigger).toBeFocused();
});

test("the lead share tray is not clipped on tablets", async ({ page, isMobile }) => {
  test.skip(isMobile, "Sets its own widths, so the desktop project covers it.");
  await openHome(page);

  for (const width of [768, 820, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    const trigger = page.getByRole("button", { name: `Share: ${LEAD_TITLE}`, exact: true }).filter({ visible: true });
    await trigger.click();
    for (const item of await page.getByRole("menuitem").all()) {
      await item.scrollIntoViewIfNeeded();
      const hit = await item.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      expect(hit, `share item reachable at ${width}px`).toBe(true);
    }
    await page.keyboard.press("Escape");
  }
});

test("a signed-out Save tap brings the sign-in prompt to the reader", async ({ page }) => {
  await openHome(page);
  const fifth = page.locator("article").filter({ visible: true }).nth(4);

  await fifth.getByRole("button", { name: /^Sign in to save/ }).click();

  await expect(page.getByText("Sign in to save articles.")).toBeInViewport();
});

test("the story and source count shows at every width", async ({ page, isMobile }) => {
  test.skip(isMobile, "Sets its own widths, so the desktop project covers it.");
  await openHome(page);

  for (const width of [320, 390, 768, 1024, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(storyCount(page), `count at ${width}px`).toHaveCount(1);
  }
});

test("filters narrow the list and Clear filters restores it", async ({ page }) => {
  await openHome(page);
  const search = page.getByLabel("Search articles");
  const category = page.getByLabel("Filter by category");
  const time = page.getByLabel("Filter by time");
  const cards = page.locator("article").filter({ visible: true });

  await search.fill("harbor");
  await expect(storyCount(page)).toHaveText(/^3 stories/);
  await expect(cards).toHaveCount(3);
  await search.fill("");

  await category.selectOption("science");
  await expect(storyCount(page)).toHaveText(/^6 stories/);
  await expect(cards).toHaveCount(6);
  await category.selectOption("all");

  await time.selectOption("1h");
  await expect(storyCount(page)).toHaveText(/^5 stories/);
  await expect(cards).toHaveCount(5);

  await search.fill("no story says this");
  await page.getByRole("button", { name: "Clear filters" }).click();

  await expect(storyCount(page)).toHaveText(/^60 stories/);
  await expect(cards).toHaveCount(30);
  await expect(search).toHaveValue("");
  await expect(time).toHaveValue("all");
});

test("a dead email link opens the sign-in form with a plain message", async ({ page }) => {
  await page.goto("/auth/confirm?next=//evil.example");

  const panel = page.locator("#public-auth-panel");
  await expect(panel.getByText("This link has expired or was already used. Sign in or request a new link.")).toBeVisible();
  await expect(panel.getByLabel("Email address")).toBeFocused();
  await expect(page).toHaveURL(/\/#public-auth-panel-login$/);

  await expect(panel.getByLabel("Email address")).toHaveAttribute("autocomplete", "email");
  await expect(panel.getByLabel("Password")).toHaveAttribute("autocomplete", "current-password");
  await panel.getByRole("button", { name: "Sign up", exact: true }).first().click();
  await expect(panel.getByLabel("Password")).toHaveAttribute("autocomplete", "new-password");
});

for (const route of ["/about", "/privacy"]) {
  test(`${route} renders`, async ({ page }) => {
    const response = await page.goto(route);

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
  });
}

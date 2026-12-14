import assert from "node:assert/strict";
import test from "node:test";

import { buildNewsRequestUrl } from "../lib/news-client.ts";

test("refresh requests use the cache-busting refresh query shape", () => {
  assert.equal(
    buildNewsRequestUrl("refresh", 123456),
    "/api/news?t=123456&fresh=1&refresh=1",
  );
});

test("update checks use one CDN-cacheable URL with no per-request timestamp", () => {
  assert.equal(
    buildNewsRequestUrl("checkForUpdates", 654321),
    "/api/news?checkForUpdates=1",
  );
  assert.equal(
    buildNewsRequestUrl("checkForUpdates"),
    "/api/news?checkForUpdates=1",
  );
});

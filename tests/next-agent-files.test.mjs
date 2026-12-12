import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

// `next dev` (also used by the browser suite) rewrites AGENTS.md when its managed
// blocks are out of date. See docs/readiness/UPGRADES.md.
const require = createRequire(import.meta.url);

test("`next dev` leaves the committed AGENTS.md unchanged", () => {
  const { hasCurrentAgentRules } = require("next/dist/server/lib/generate-agent-files.js");
  assert.equal(hasCurrentAgentRules(fileURLToPath(new URL("..", import.meta.url))), true,
    "commit the AGENTS.md block of the installed Next.js version");
  assert.match(require("node:fs").readFileSync(new URL("../next.config.ts", import.meta.url), "utf8"), /agentUpgrade: false/);
});

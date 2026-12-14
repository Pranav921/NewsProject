import { expect, test as base, type BrowserContext } from "@playwright/test";
import { BACKEND_HOST, SUPABASE_HOST } from "./env";

export { expect };

const ALLOWED_HOSTS = new Set([BACKEND_HOST, SUPABASE_HOST]);

/** Blocks every host but the backend app and the local Supabase. */
export async function isolateBackend(context: BrowserContext) {
  await context.route((url) => !ALLOWED_HOSTS.has(url.host), (route) => route.abort("blockedbyclient"));
  await context.routeWebSocket((url) => !ALLOWED_HOSTS.has(url.host), (socket) => socket.close());
}

export const test = base.extend({
  context: async ({ context }, provide) => {
    await isolateBackend(context);
    await provide(context);
  },
});

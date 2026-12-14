// The Supabase client is large, so it is fetched only when needed: signed-out
// pages must not import "./client" statically.

export function preloadSupabaseClient() {
  // A failed preload is retried, and reported, by the action that needs the client.
  void import("./client").catch(() => {});
}

export async function loadSupabaseBrowserClient() {
  const { createSupabaseBrowserClient } = await import("./client");
  return createSupabaseBrowserClient();
}

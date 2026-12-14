"use client";

import { postAuth } from "@/lib/auth-client";
import { GENERIC_AUTH_MESSAGE, MIN_PASSWORD_LENGTH } from "@/lib/auth-messages";
import { loadSupabaseBrowserClient } from "@/lib/supabase/load-client";
import { useHydrated } from "@/lib/use-hydrated";
import Link from "next/link";
import { type FormEvent, useState } from "react";

const INPUT_CLASSES =
  "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-base text-slate-700 outline-none focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2";

/** `email` is the session's account: the one the new password is for. */
export function UpdatePasswordForm({ email }: { email?: string }) {
  const hydrated = useHydrated();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSignOut() {
    setIsSubmitting(true);
    setMessage(null);

    const { error } = await loadSupabaseBrowserClient()
      .then((supabase) => supabase.auth.signOut())
      .catch((error: unknown) => ({ error }));

    if (error) {
      setMessage("Couldn't sign out. Please try again.");
      setIsSubmitting(false);
      return;
    }

    // A full load, so the sign-in panel opens and nothing from this account stays.
    window.location.replace("/#public-auth-panel-login");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage(null);

    try {
      const result = await postAuth("update-password", { password, confirmation });
      setIsDone(true);
      setMessage(result.message ?? GENERIC_AUTH_MESSAGE);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : GENERIC_AUTH_MESSAGE);
    } finally { setIsSubmitting(false); }
  }

  return (
    <div className="max-w-md">
      {isDone || !email ? null : (
        <div className="mb-3 flex flex-wrap items-center gap-x-3">
          <p className="break-all">Signed in as {email}</p>
          <button
            className="inline-flex min-h-11 items-center rounded-lg underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-70"
            type="button"
            onClick={handleSignOut}
            disabled={!hydrated || isSubmitting}
          >
            Not your account? Sign out
          </button>
        </div>
      )}

      {isDone ? null : (
        // The server validates, so every error reads the same way in the region below.
        // A native submit would put the password in the URL: post, and no button until hydrated.
        <form className="space-y-3" method="post" noValidate onSubmit={handleSubmit}>
          <label className="block">
            New password (at least {MIN_PASSWORD_LENGTH} characters)
            <input
              className={INPUT_CLASSES}
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <label className="block">
            Confirm new password
            <input
              className={INPUT_CLASSES}
              type="password"
              name="confirmation"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          <button
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            type="submit"
            disabled={!hydrated || isSubmitting}
          >
            {isSubmitting ? "Working..." : "Set new password"}
          </button>
        </form>
      )}

      <div aria-live="polite">
        {message ? (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
            {message}
          </p>
        ) : null}
      </div>

      {isDone ? (
        <Link className="mt-3 inline-flex min-h-11 items-center underline underline-offset-2" href="/">
          Continue to Kicker News
        </Link>
      ) : null}
    </div>
  );
}

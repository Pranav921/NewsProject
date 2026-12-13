"use client";

import { loadSupabaseBrowserClient } from "@/lib/supabase/load-client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type UserMenuProps = {
  email: string | null;
  className?: string;
  variant?: "button" | "card" | "inline" | "menu";
};

export function UserMenu({
  email,
  className,
  variant = "card",
}: UserMenuProps) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Only signed-in readers see this menu: have their client running before a click.
  useEffect(() => {
    void loadSupabaseBrowserClient().catch(() => {});
  }, []);

  async function handleSignOut() {
    setIsPending(true);
    setMessage(null);

    const { error } = await loadSupabaseBrowserClient()
      .then((supabase) => supabase.auth.signOut())
      .catch((error: unknown) => ({ error }));

    if (error) {
      setMessage("Couldn't sign out. Please try again.");
      setIsPending(false);
      return;
    }

    router.replace("/");
    router.refresh();
  }

  if (variant === "button") {
    return (
      <>
        <button
          className={`inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-white px-4 py-2 tracking-normal text-[var(--text-sub)] transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 ${className ?? ""}`}
          type="button"
          onClick={handleSignOut}
          disabled={isPending}
        >
          {isPending ? "Signing out…" : "Sign out"}
        </button>
        {message ? (
          <p className="col-span-full text-sm text-rose-700" role="alert">
            {message}
          </p>
        ) : null}
      </>
    );
  }

  if (variant === "menu") {
    return (
      <div className="space-y-2 font-sans">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-sub)]">
            Signed in
          </p>
          <p className="mt-1 break-all text-sm font-medium tracking-normal text-[var(--text-sub)]">
            {email ?? "Account"}
          </p>
        </div>
        <button
          className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-[var(--border)] bg-white px-4 py-2 tracking-normal text-[var(--text-sub)] transition-colors hover:bg-[var(--background)] hover:text-[var(--text-sub)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          type="button"
          onClick={handleSignOut}
          disabled={isPending}
        >
          {isPending ? "Signing out…" : "Sign out"}
        </button>
        {message ? (
          <p
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
            aria-live="polite"
          >
            {message}
          </p>
        ) : null}
      </div>
    );
  }

  if (variant === "inline") {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="inline-flex min-h-9 items-center rounded-full px-3 text-sm text-slate-700">
          {email ?? "Account"}
        </span>
        <button
          className="inline-flex min-h-9 items-center justify-center rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          type="button"
          onClick={handleSignOut}
          disabled={isPending}
        >
          {isPending ? "Signing out…" : "Sign out"}
        </button>
        {message ? (
          <p
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
            aria-live="polite"
          >
            {message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="w-full rounded-[1.1rem] border border-slate-200 bg-white/90 p-3 shadow-[0_10px_24px_rgba(15,23,42,0.05)]">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Signed in
          </p>
          <p className="mt-1 break-all text-sm font-medium text-slate-900">
            {email ?? "Account"}
          </p>
        </div>

        <div className="flex sm:items-center sm:justify-end">
          <button
            className="inline-flex min-h-10 items-center justify-center rounded-full border border-slate-300 bg-slate-50 px-4 py-2 text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            type="button"
            onClick={handleSignOut}
            disabled={isPending}
          >
            {isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>

      {message ? (
        <p
          className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
          aria-live="polite"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

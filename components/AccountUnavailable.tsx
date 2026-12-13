import Link from "next/link";

export function AccountUnavailableNotice() {
  return (
    <p
      className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
      role="status"
    >
      Your account is temporarily unavailable. News still works.
    </p>
  );
}

// Stands in for signed-in pages, which have nothing to show without an account.
export function AccountUnavailablePage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 bg-[var(--background)] px-4 py-8 sm:px-6 lg:px-8">
      <AccountUnavailableNotice />
      <div>
        <Link
          className="editorial-outline-button inline-flex min-h-11 items-center justify-center px-5 py-2 text-sm font-medium transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)]"
          href="/"
        >
          Back to Kicker News
        </Link>
      </div>
    </main>
  );
}

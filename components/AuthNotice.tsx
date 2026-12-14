"use client";

import { EMAIL_CONFIRMED_MESSAGE } from "@/lib/auth-messages";
import { useEffect, useState } from "react";

/** The one-time notice after an emailed link: shown once, then dropped from the URL. */
export function AuthNotice() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Deferred so the router has taken over history before the URL is rewritten.
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("auth") !== "confirmed") return;
      url.searchParams.delete("auth");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      setIsVisible(true);
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status">
      {isVisible ? (
        <div className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 sm:mx-6">
          <p>{EMAIL_CONFIRMED_MESSAGE}</p>
          <button
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-slate-600 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            type="button"
            onClick={() => setIsVisible(false)}
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}

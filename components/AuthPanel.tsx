"use client";

import { trackEvent } from "@/lib/analytics";
import { postAuth, submitPasswordAuth } from "@/lib/auth-client";
import { requestAccountFocus } from "@/lib/auth-focus";
import { CONFIRMATION_SENT_MESSAGE, GENERIC_AUTH_MESSAGE, LINK_EXPIRED_MESSAGE, LINK_LIMITED_MESSAGE, LINK_UNCHECKED_MESSAGE } from "@/lib/auth-messages";
import { preloadSupabaseClient } from "@/lib/supabase/load-client";
import { useHydrated } from "@/lib/use-hydrated";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

type AuthMode = "login" | "signup";

// What a failed email link leaves in `?auth=`.
const LINK_NOTICES = new Map([
  ["link-expired", LINK_EXPIRED_MESSAGE],
  ["link-unchecked", LINK_UNCHECKED_MESSAGE],
  ["link-limited", LINK_LIMITED_MESSAGE],
]);

type AuthPanelProps = {
  syncWithHash?: boolean;
};

export function AuthPanel({ syncWithHash = false }: AuthPanelProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const emailRef = useRef<HTMLInputElement>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // The signed-in page needs the client next, so fetch it once the reader opens sign-in.
  useEffect(preloadSupabaseClient, []);

  useEffect(() => {
    if (!syncWithHash) {
      return;
    }

    // The panel mounts after the browser's own anchor scroll, so bring it into view here.
    function showAndFocusEmail() {
      const input = emailRef.current;
      if (!input) return;
      input.closest("#public-auth-panel")?.scrollIntoView({ block: "start", behavior: "instant" });
      input.scrollIntoView({ block: "nearest", behavior: "instant" });
      input.focus({ preventScroll: true });
    }

    function setMode(nextMode: AuthMode) {
      setAuthMode(nextMode);
      setMessage(null);
      showAndFocusEmail();
    }

    function modeFromHash(): AuthMode | null {
      if (window.location.hash === "#public-auth-panel-signup") return "signup";
      if (window.location.hash === "#public-auth-panel-login") return "login";
      return null;
    }

    function updateModeFromHash() {
      const nextMode = modeFromHash();
      if (nextMode) setMode(nextMode);
    }

    function handleModeChange(event: Event) {
      const nextMode = (event as CustomEvent<{ mode?: AuthMode }>).detail?.mode;

      if (nextMode === "login" || nextMode === "signup") {
        setMode(nextMode);
      }
    }

    // Opening leaves the message alone: a failed email link sets one here, and
    // this effect runs twice in development.
    function openPanel() {
      setAuthMode(modeFromHash() ?? "login");
      showAndFocusEmail();

      const url = new URL(window.location.href);
      const notice = LINK_NOTICES.get(url.searchParams.get("auth") ?? "");
      if (!notice) return;
      setMessage(notice);
      url.searchParams.delete("auth");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }

    openPanel();
    window.addEventListener("hashchange", updateModeFromHash);
    window.addEventListener("public-auth-mode-change", handleModeChange);

    return () => {
      window.removeEventListener("hashchange", updateModeFromHash);
      window.removeEventListener("public-auth-mode-change", handleModeChange);
    };
  }, [syncWithHash]);

  function showSignedIn() {
    requestAccountFocus();
    router.replace("/");
    router.refresh();
  }

  async function handleSignUp() {
    trackEvent("account_signup_attempt", {
      auth_mode: "signup",
      method: "password",
    });

    setIsSubmitting(true);
    setMessage(null);

    try {
      const result = await submitPasswordAuth("signup", email, password);
      if (result.confirmationRequired) {
        trackEvent("account_signup_success", {
          auth_mode: "signup",
          confirmation_required: true,
        });
        setMessage(result.message ?? CONFIRMATION_SENT_MESSAGE);
      } else {
        trackEvent("account_signup_success", {
          auth_mode: "signup",
          confirmation_required: false,
        });
        showSignedIn();
        return;
      }

    } catch (error) {
      setMessage(error instanceof Error ? error.message : GENERIC_AUTH_MESSAGE);
    } finally { setIsSubmitting(false); }
  }

  async function handleSignIn() {
    trackEvent("account_login_attempt", {
      auth_mode: "login",
      method: "password",
    });

    setIsSubmitting(true);
    setMessage(null);

    try {
      await submitPasswordAuth("login", email, password);
      trackEvent("account_login_success", {
        auth_mode: "login",
      });
      showSignedIn();
      return;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : GENERIC_AUTH_MESSAGE);
    } finally { setIsSubmitting(false); }
  }

  async function handleForgotPassword() {
    const emailInput = emailRef.current;

    if (!emailInput?.value.trim() || !emailInput.checkValidity()) {
      setMessage("Enter your email address, then choose Forgot password.");
      emailInput?.focus();
      return;
    }

    setIsSubmitting(true);
    setMessage(null);

    try {
      const result = await postAuth("reset-password", { email: email.trim() });
      setMessage(result.message ?? GENERIC_AUTH_MESSAGE);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : GENERIC_AUTH_MESSAGE);
    } finally { setIsSubmitting(false); }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void (authMode === "login" ? handleSignIn() : handleSignUp());
  }

  return (
    <div className="w-full max-w-md rounded-[1.4rem] border border-slate-200 bg-white p-4.5 shadow-[0_14px_32px_rgba(15,23,42,0.07)]">
      <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1">
        <button
          className={`hit-target rounded-full px-4 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 ${
            authMode === "login"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-white"
          }`}
          type="button"
          onClick={() => {
            setAuthMode("login");
            setMessage(null);
          }}
          aria-pressed={authMode === "login"}
        >
          Sign in
        </button>
        <button
          className={`hit-target rounded-full px-4 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 ${
            authMode === "signup"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-white"
          }`}
          type="button"
          onClick={() => {
            setAuthMode("signup");
            setMessage(null);
          }}
          aria-pressed={authMode === "signup"}
        >
          Sign up
        </button>
      </div>

      <h2 className="mt-3.5 text-[1.55rem] font-semibold tracking-tight text-slate-900">
        {authMode === "login" ? "Welcome back" : "Create your account"}
      </h2>
      <p className="mt-1.5 text-sm leading-5 text-slate-500">
        {authMode === "login"
          ? "Sign in to your feed, saved stories, and newsletter settings."
          : "Create an account to sync saved stories and newsletter preferences."}
      </p>

      {/* A native submit would put the password in the URL: post, and no button until hydrated. */}
      <form method="post" onSubmit={handleSubmit}>
        <div className="mt-3.5 space-y-2.5">
          <label className="sr-only" htmlFor="auth-email">
            Email address
          </label>
          <input
            ref={emailRef}
            id="auth-email"
            name="email"
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-slate-700 outline-none transition-colors focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />

          <label className="sr-only" htmlFor="auth-password">
            Password
          </label>
          <input
            id="auth-password"
            name="password"
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-slate-700 outline-none transition-colors focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={authMode === "login" ? "current-password" : "new-password"}
            required
          />
        </div>

        {authMode === "login" ? (
          <div className="mt-1.5 flex justify-end">
            <button
              className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm text-slate-600 underline underline-offset-2 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-70"
              type="button"
              onClick={handleForgotPassword}
              disabled={isSubmitting}
            >
              Forgot password?
            </button>
          </div>
        ) : null}

        <button
          className={`${authMode === "login" ? "mt-1.5" : "mt-3.5"} inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70`}
          type="submit"
          disabled={!hydrated || isSubmitting}
        >
          {isSubmitting
            ? "Working..."
            : authMode === "login"
              ? "Sign in"
              : "Sign up"}
        </button>
      </form>

      {/* Always rendered, so a screen reader hears each new message. */}
      <div aria-live="polite">
        {message ? (
          <p className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
            {message}
          </p>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { trackEvent } from "@/lib/analytics";
import {
  NEWSLETTER_CADENCE_DESCRIPTION,
  NEWSLETTER_CADENCE_OPTIONS,
  toNewsletterCadence,
} from "@/lib/newsletter-subscription-settings";
import type { NewsletterSortOrder } from "@/lib/types";
import Link from "next/link";
import { useState } from "react";

type NewsletterSubscriptionStatus = "active" | "inactive" | "none";

type NewsletterSignupProps = {
  initialSortOrder?: NewsletterSortOrder;
  // The signed-in account address. Null shows the account call-to-action.
  initialEmail?: string | null;
  // The stored value, which may be a legacy one.
  initialFrequency?: string | null;
  initialSubscriptionStatus?: NewsletterSubscriptionStatus;
  title?: string;
  description?: string;
};

const FOCUS_RING_CLASSES =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2";
const FIELD_CLASSES = `mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-base text-slate-700 transition-colors focus:border-sky-700 ${FOCUS_RING_CLASSES}`;
const SECONDARY_LINK_CLASSES = `inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4.5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 ${FOCUS_RING_CLASSES}`;

export function NewsletterSignup({
  initialEmail = null,
  initialSortOrder = "default",
  initialFrequency = "daily",
  initialSubscriptionStatus = "none",
  title = "Newsletter sign-up",
  description = "Get Kicker News headlines by email, Daily or Weekly.",
}: NewsletterSignupProps) {
  const [sortOrder, setSortOrder] = useState<NewsletterSortOrder>(initialSortOrder);
  const [preferredFrequency, setPreferredFrequency] = useState(() =>
    toNewsletterCadence(initialFrequency),
  );
  const [subscriptionStatus, setSubscriptionStatus] =
    useState<NewsletterSubscriptionStatus>(initialSubscriptionStatus);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<
    "error" | "info" | "success" | null
  >(null);

  async function saveSubscription(method: "DELETE" | "POST") {
    setIsSubmitting(true);
    setMessage(null);
    setMessageTone(null);

    try {
      const response =
        method === "POST"
          ? await fetch("/api/newsletter/subscribe", {
              method,
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                preferredFrequency,
                sortOrder,
              }),
            })
          : await fetch("/api/newsletter-subscriptions", {
              method,
              headers: {
                "Content-Type": "application/json",
              },
            });
      const result = (await response.json()) as { error?: string; message?: string };

      if (!response.ok) {
        setMessage(result.error ?? result.message ?? "Something went wrong. Please try again.");
        setMessageTone("error");
      } else if (method === "DELETE") {
        setSubscriptionStatus("inactive");
        setMessage(
          result.message ?? "You have been unsubscribed from newsletter emails.",
        );
        setMessageTone("success");
      } else {
        trackEvent("newsletter_signup_success", {
          frequency: preferredFrequency,
          location: title,
        });
        setSubscriptionStatus("active");
        setMessage(result.message ?? "You have been added to the newsletter list.");
        setMessageTone("success");
      }
    } catch {
      setMessage("Something went wrong. Please try again.");
      setMessageTone("error");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setIsSubmitting(true);
    setMessage(null);
    setMessageTone(null);
    trackEvent("newsletter_signup_submit", {
      frequency: preferredFrequency,
      location: title,
    });
    await saveSubscription("POST");
  }

  return (
    <div className="rounded-[1.4rem] border border-slate-200 bg-white p-4.5 shadow-[0_14px_32px_rgba(15,23,42,0.06)]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700">
            Newsletter
          </p>
          <h2 className="mt-1 text-[1.2rem] font-semibold tracking-tight text-slate-900">
            {title}
          </h2>
        </div>
        <span className="inline-flex w-fit rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
          Tailor delivery
        </span>
      </div>
      <p className="mt-2 text-sm leading-5 text-slate-500">{description}</p>

      {initialEmail ? (
        <div className="mt-3.5">
          <label className="block text-sm font-medium text-slate-700" htmlFor="newsletter-signup-email">
            Email
          </label>
          <input
            id="newsletter-signup-email"
            aria-describedby="newsletter-signup-email-note"
            className={FIELD_CLASSES}
            type="email"
            value={initialEmail}
            readOnly
          />
          <p id="newsletter-signup-email-note" className="mt-1 text-sm leading-5 text-slate-500">
            Newsletter emails go to your account address.
          </p>
        </div>
      ) : null}

      {!initialEmail ? (
        <div className="mt-3.5">
          <p className="text-sm leading-6 text-slate-600">
            Newsletter emails go to your account address, so you need an account to subscribe.
          </p>
          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
            <Link
              className={`editorial-primary-button inline-flex min-h-11 items-center justify-center px-4.5 py-2.5 text-sm font-medium ${FOCUS_RING_CLASSES}`}
              href="/#public-auth-panel-signup"
            >
              Create a free account
            </Link>
            <Link className={SECONDARY_LINK_CLASSES} href="/#public-auth-panel-login">
              Sign in
            </Link>
          </div>
        </div>
      ) : subscriptionStatus === "active" ? (
        <div className="mt-3.5 rounded-[1.15rem] border border-emerald-200 bg-emerald-50/70 p-4">
          <h3 className="text-base font-semibold text-slate-900">
            You are subscribed to the Kicker News newsletter.
          </h3>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            You&apos;ll receive updates based on your saved newsletter preferences.
          </p>
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <a className={SECONDARY_LINK_CLASSES} href="/account#newsletter">
              Change newsletter settings
            </a>
            <button
              className={`inline-flex min-h-11 items-center justify-center rounded-xl border border-rose-200 bg-white px-4.5 py-2.5 text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-70 ${FOCUS_RING_CLASSES}`}
              type="button"
              onClick={() => void saveSubscription("DELETE")}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Unsubscribing..." : "Unsubscribe"}
            </button>
          </div>
        </div>
      ) : subscriptionStatus === "inactive" ? (
        <div className="mt-3.5 rounded-[1.15rem] border border-slate-200 bg-slate-50 p-4">
          <h3 className="text-base font-semibold text-slate-900">
            Your newsletter subscription is paused.
          </h3>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            Resubscribe any time, or update your full preferences from account settings.
          </p>
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <button
              className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4.5 py-2.5 text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-70 ${FOCUS_RING_CLASSES}`}
              type="button"
              onClick={() => void saveSubscription("POST")}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Resubscribing..." : "Resubscribe"}
            </button>
            <a className={SECONDARY_LINK_CLASSES} href="/account#newsletter">
              Change newsletter settings
            </a>
          </div>
        </div>
      ) : (
        <form className="mt-3.5 space-y-3" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Frequency
            <select
              aria-describedby="newsletter-signup-frequency-note"
              className={FIELD_CLASSES}
              value={preferredFrequency}
              onChange={(event) =>
                setPreferredFrequency(toNewsletterCadence(event.target.value))
              }
            >
              {NEWSLETTER_CADENCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <p id="newsletter-signup-frequency-note" className="!mt-1 text-sm leading-5 text-slate-500">
            {NEWSLETTER_CADENCE_DESCRIPTION}
          </p>

          <label className="block text-sm font-medium text-slate-700">
            Newsletter order
            <select className={FIELD_CLASSES} value={sortOrder} onChange={(event) => setSortOrder(event.target.value as NewsletterSortOrder)}>
              <option value="default">Default article order</option>
              <option value="category">Group by category</option>
            </select>
          </label>

          <button
            className={`inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-70 ${FOCUS_RING_CLASSES}`}
            type="submit"
            disabled={isSubmitting}
            onClick={() =>
              trackEvent("newsletter_signup_click", {
                location: title,
              })
            }
          >
            {isSubmitting ? "Saving..." : "Join newsletter"}
          </button>
        </form>
      )}

      {/* Always rendered, so a screen reader hears each new message. */}
      <div aria-live="polite">
        {message ? (
          <p
            className={`mt-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${
              messageTone === "error"
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : messageTone === "info"
                  ? "border-sky-200 bg-sky-50 text-sky-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {messageTone === "error" ? <strong>Error: </strong> : null}
            {message}
          </p>
        ) : null}
      </div>
    </div>
  );
}

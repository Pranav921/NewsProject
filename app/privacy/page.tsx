import { PublicPageShell } from "@/components/PublicPageShell";
import { buildPageMetadata } from "@/lib/seo";
import type { Metadata } from "next";

export const metadata: Metadata = buildPageMetadata({
  description:
    "Read the Kicker News privacy overview covering accounts, saved stories, newsletter subscriptions, email tracking, analytics, and unsubscribe behavior.",
  pathname: "/privacy",
  title: "Kicker News Privacy",
});

export default function PrivacyPage() {
  return (
    <PublicPageShell
      badge="Privacy"
      title="Privacy overview"
      description="Kicker News keeps the data it needs to run accounts, saved stories, alerts, newsletters, and engagement reporting."
    >
      <p>
        If you create an account, we store your account email address, your saved
        stories, alert keywords, and dashboard preferences.
      </p>
      <p>
        If you subscribe to the newsletter, we store your email address,
        newsletter preferences, delivery history, and unsubscribe status. We also
        keep article-level send history so the same article is not repeatedly sent
        to you.
      </p>
      <p>
        Newsletter emails include open tracking and click tracking. When an email
        is opened or one of its story links is clicked, we record the event with
        the IP address and user agent of the request. We use this to measure
        engagement, improve delivery, personalize your newsletter, and show you
        analytics about your own newsletter activity.
      </p>
      <p>
        These companies process data for us: Supabase (database and sign-in),
        Resend (email delivery), Vercel (hosting), Upstash (rate limiting and
        caching), and Sentry (error monitoring).
      </p>
      <p>
        We do not currently delete this data on a fixed schedule. We keep it until
        you ask us to delete it.
      </p>
      <p>
        You can unsubscribe from newsletters at any time using the unsubscribe
        link included in newsletter emails. To have your account and newsletter
        data deleted, or to ask a privacy question, email{" "}
        <a className="font-medium text-[var(--accent)] underline underline-offset-2 hover:text-[var(--navy)]" href="mailto:latest@kicker.news">
          latest@kicker.news
        </a>{" "}
        from the address the data belongs to.
      </p>
    </PublicPageShell>
  );
}

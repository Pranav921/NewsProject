import { PublicPageShell } from "@/components/PublicPageShell";
import { buildPageMetadata } from "@/lib/seo";
import type { Metadata } from "next";

export const metadata: Metadata = buildPageMetadata({
  description:
    "What Kicker News collects, where it is stored, which companies process it, and how cookies, IP addresses, error reports and AI features are handled.",
  pathname: "/privacy",
  title: "Kicker News Privacy",
});

export default function PrivacyPage() {
  return (
    <PublicPageShell
      badge="Privacy"
      title="Privacy overview"
      description="This page describes what Kicker News handles today: accounts, newsletters, email events, cookies, IP addresses, error reports and AI features."
    >
      <h2>Accounts</h2>
      <p>
        If you create an account, we store your email address. Your password is
        handled by Supabase Auth, our sign-in provider: the app passes it to
        Supabase when you sign up, sign in or change it, and never keeps it in
        its own tables. We also store your saved stories,
        alert keywords and dashboard preferences in our database, with your
        account. Alert keywords are also kept in your browser&apos;s local storage
        on the device you use.
      </p>

      <h2>Newsletters</h2>
      <p>
        If you subscribe to the newsletter, we store your email address,
        newsletter preferences, delivery history, and unsubscribe status. We also
        keep a record of which articles have been sent to you, so the same article
        is not sent to you again.
      </p>

      <h2>Email open and click events</h2>
      <p>
        Newsletter emails include open tracking and click tracking. When an email
        is opened or one of its story links is clicked, we record the event with
        the subscriber email and the send record it belongs to. Click events also
        store the article link, title and source that was clicked. Where the
        request includes them, we also record the IP address and user agent of
        that request.
      </p>

      <h2>AI features</h2>
      <p>
        When you use the AI features, the question you ask and the article details
        needed to answer it, such as titles, sources and summaries, are sent to
        Anthropic, which generates the response. The question text itself is not
        stored: Ask Kicker caches its answer in Upstash under a one-way hash of
        your account and your question. The cached record holds that hash, the
        answer, and the article evidence it was based on, until the cache entry
        expires. Briefings are cached in Upstash under a scope key.
      </p>

      <h2>IP addresses</h2>
      <p>
        We process IP addresses for rate limiting, to limit how often requests can
        be made. These are sent to Upstash, where they are stored under a key that
        combines the limit scope and the IP address. Ask Kicker also stores a
        SHA-256 hash of your IP address in Upstash, with per-user usage counters.
      </p>

      <h2>Cookies</h2>
      <p>
        Signing in sets cookies named like <code>sb-…-auth-token</code>. These keep
        you signed in while you use the site. We do not set advertising cookies,
        and no third-party analytics scripts are loaded.
      </p>

      <h2>Error reports</h2>
      <p>
        If the site hits an error, we send an error report to Sentry. Reports
        contain the type of error, the app file and function where it happened,
        and timing and status details. We remove message text, request data,
        cookies, headers, user details and other page content before a report
        leaves the site. For a sample of page requests (about 10% in production)
        we also send timing data for the request, with no request content.
      </p>

      <h2>Companies that process data for us</h2>
      <p>
        These companies process data for us: Supabase (database and sign-in),
        Resend (email delivery), Vercel (hosting), Upstash (rate limiting and
        caching), Sentry (error monitoring), and Anthropic (AI features).
      </p>

      <h2>Deleting your data</h2>
      <p>
        Account, saved-story, newsletter and email-event records are not deleted
        on a fixed schedule. We keep them until you ask us to delete them. Cached
        AI answers and briefings, and rate-limit counters, expire on their own.
        Error reports are kept by Sentry under the retention settings of our
        Sentry account.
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

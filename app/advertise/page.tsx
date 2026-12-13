import { PublicPageShell } from "@/components/PublicPageShell";
import { buildPageMetadata } from "@/lib/seo";
import type { Metadata } from "next";

export const metadata: Metadata = buildPageMetadata({
  description:
    "Explore newsletter sponsorship and advertising opportunities with Kicker News.",
  pathname: "/advertise",
  title: "Advertise with Kicker News",
});

const ADVERTISING_MAILTO = `mailto:latest@kicker.news?subject=${encodeURIComponent(
  "Advertising inquiry",
)}&body=${encodeURIComponent("Company:\r\nGoals:\r\nTiming:\r\n")}`;

export default function AdvertisePage() {
  return (
    <PublicPageShell
      badge="Advertise"
      title="Partner with Kicker News"
      description="Kicker News is building a focused reader product around trusted RSS coverage and newsletter engagement."
    >
      <p>
        If you are interested in newsletter sponsorships, launch partnerships,
        or audience-relevant promotions, Kicker News can support lightweight
        advertising conversations built around a clean reader experience.
      </p>
      <p>
        Early opportunities may include newsletter top placements, mid-email
        sponsor slots, and in-feed website placements for brands aligned with
        news, productivity, research, media, and information tools.
      </p>
      <p>In your email, include your company, campaign goals and desired timing.</p>
      <div className="flex flex-col items-start gap-3">
        <a
          className="editorial-primary-button inline-flex min-h-11 items-center justify-center px-4.5 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
          href={ADVERTISING_MAILTO}
        >
          Email latest@kicker.news
        </a>
        <p>
          No mail app? Copy the address:{" "}
          <span className="select-all font-medium text-[var(--foreground)]">latest@kicker.news</span>
        </p>
      </div>
    </PublicPageShell>
  );
}

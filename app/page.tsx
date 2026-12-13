import { DashboardView } from "@/components/DashboardView";
import { PublicNewsView } from "@/components/PublicNewsView";
import { PublicFooter } from "@/components/PublicFooter";
import { enhanceLeadArticleImage } from "@/lib/article-images";
import { toClientArticles } from "@/lib/client-articles";
import { fromAlertKeywordRows } from "@/lib/custom-alerts";
import { getNewsSnapshot } from "@/lib/rss";
import { fromSavedArticleRows } from "@/lib/saved-articles";
import {
  buildCanonicalUrl,
  buildPageMetadata,
  getOrganizationLogoUrl,
  getSiteUrl,
  serializeJsonLd,
  SITE_NAME,
} from "@/lib/seo";
import { isAiEnabled } from "@/lib/ai/feature-flag";
import { getPageAuth } from "@/lib/supabase/server";
import type { FeedStatus, NewsItem } from "@/lib/types";
import { normalizeUserPreferences } from "@/lib/user-preferences";
import type { Metadata } from "next";
import { after } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = buildPageMetadata({
  description:
    "Browse trusted U.S. and world headlines in one clean feed. Sign in to save stories, set alerts, and personalize your newsletter.",
  pathname: "/",
  title: "Kicker News | Today's Top Headlines in One Clean Feed",
});

export default async function Home() {
  const { supabase, user, accountUnavailable } = await getPageAuth();

  let articles: NewsItem[] = [];
  // Partial outages travel as structured feedStatus (shown as a quiet notice);
  // feedErrorMessage is reserved for "no stories could be loaded at all".
  let feedStatus: FeedStatus | null = null;
  let feedErrorMessage: string | null = null;

  // Background refreshes outlive the response (required on Vercel).
  const defer = (task: Promise<unknown>) => after(() => task);

  try {
    const snapshot = await getNewsSnapshot({ defer });
    articles = snapshot.articles;
    feedStatus = snapshot.feedStatus;
    if (!articles.length) throw new Error("no-available-feeds");
    articles = enhanceLeadArticleImage(articles, defer);
  } catch {
    feedErrorMessage =
      "We couldn't load the live feed right now. Please refresh and try again in a moment.";
  }

  const homepageStructuredData = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      logo: getOrganizationLogoUrl(),
      name: SITE_NAME,
      url: getSiteUrl(),
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      description:
        "Browse trusted U.S. and world headlines in one clean feed. Sign in to save stories, set alerts, and personalize your newsletter.",
      name: SITE_NAME,
      url: getSiteUrl(),
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: articles.slice(0, 10).map((article, index) => ({
        "@type": "ListItem",
        item: {
          "@type": "CreativeWork",
          ...(article.publishedAt ? { datePublished: article.publishedAt } : {}),
          ...(article.source
            ? {
                provider: {
                  "@type": "Organization",
                  name: article.source,
                },
              }
            : {}),
          name: article.title,
          url: article.link,
        },
        position: index + 1,
        url: article.link,
      })),
      name: "Kicker News public feed",
      url: buildCanonicalUrl("/"),
    },
  ];

  if (!user) {
    return (
      <div className="mx-auto flex min-h-screen w-full flex-1 flex-col px-3 py-4 sm:px-6 sm:py-6 lg:px-7 xl:px-7 2xl:px-8">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(homepageStructuredData),
          }}
        />
        <PublicNewsView
          accountUnavailable={accountUnavailable}
          articles={toClientArticles(articles)}
          feedErrorMessage={feedErrorMessage}
          feedStatus={feedStatus}
        />
      </div>
    );
  }

  const [
    { data: userPreferencesRow },
    { data: savedArticleRows },
    { data: alertKeywordRows },
  ] = await Promise.all([
    supabase
      .from("user_preferences")
      .select("default_source_filter, default_time_filter, default_view_mode")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("saved_articles")
      .select("article_link, title, source, summary, published_at, category")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("user_alert_keywords")
      .select("keyword")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
  ]);
  const initialPreferences = normalizeUserPreferences(
    userPreferencesRow
      ? {
          defaultSourceFilter: userPreferencesRow.default_source_filter,
          defaultTimeFilter: userPreferencesRow.default_time_filter,
          defaultViewMode: userPreferencesRow.default_view_mode,
        }
      : null,
  );
  const initialSavedArticles = fromSavedArticleRows(savedArticleRows);
  const initialAlertKeywords = fromAlertKeywordRows(alertKeywordRows);
  const aiEnabled = isAiEnabled(process.env);

  return (
    <div className="mx-auto flex w-full flex-1 flex-col px-3 py-4 sm:px-6 lg:px-7 lg:py-5 xl:px-7 2xl:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(homepageStructuredData),
        }}
      />
      <DashboardView
        // One shared AI switch for both panels; both API routes still enforce it per request.
        aiBriefingEnabled={aiEnabled}
        askKickerEnabled={aiEnabled}
        articles={toClientArticles(articles)}
        feedErrorMessage={feedErrorMessage}
        feedStatus={feedStatus}
        initialAlertKeywords={initialAlertKeywords}
        initialPreferences={initialPreferences}
        initialSavedArticles={initialSavedArticles}
        userEmail={user.email ?? null}
        userId={user.id}
      />
      {/* A div: a footer inside a section is not a page landmark. */}
      <div className="mt-5">
        <PublicFooter />
      </div>
    </div>
  );
}

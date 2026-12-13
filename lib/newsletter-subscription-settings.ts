import type { NewsletterCadence } from "./newsletter.ts";
import type {
  NewsletterArticleMode,
  NewsletterEmailFormat,
  NewsletterSortOrder,
} from "./types.ts";

export type NewsletterSubscriptionRequest = {
  articleMode?: string;
  sortOrder?: string;
  email?: string;
  emailFormat?: string;
  frequency?: string;
  preferredFrequency?: string;
};

export type ValidatedNewsletterSettings =
  | {
      errorMessage: string;
      status: number;
    }
  | {
      articleMode: NewsletterArticleMode;
      sortOrder: NewsletterSortOrder;
      // Always cleared: no offered cadence uses it.
      customFrequency: null;
      emailFormat: NewsletterEmailFormat;
      frequency: NewsletterCadence;
      status: 200;
    };

export const NEWSLETTER_CADENCE_OPTIONS: Array<{
  label: string;
  value: NewsletterCadence;
}> = [
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
];

export const NEWSLETTER_CADENCE_DESCRIPTION =
  "Daily is a once-a-day email of recent stories from your sources. Weekly is a once-a-week email of top stories from your sources, not a complete record of the week.";

// Shown after joining. A new reader is due at the next send; a returning one only
// once their cadence has passed since their last email.
export function describeNewSubscription(frequency: string, returning = false) {
  const [name, sendName, period] =
    frequency === "weekly" ? ["Weekly", "send", "week"] : ["Daily", "daily send", "day"];

  return returning
    ? `You have been resubscribed. Your next ${name} email goes out once a ${period} has passed since your last one and there are new stories.`
    : `You are subscribed to the ${name} newsletter. Your first email goes out with the next ${sendName} that has new stories.`;
}

// The cadence shown for a stored value: legacy `hourly` and `custom` are Daily.
export function toNewsletterCadence(
  frequency: string | null | undefined,
): NewsletterCadence {
  return frequency === "weekly" ? "weekly" : "daily";
}

// The content choices a request actually made. A resubscribe writes only these,
// so the stored article mode and email format survive a request without them.
export function getRequestedContentColumns(
  body: NewsletterSubscriptionRequest,
  settings: {
    articleMode: NewsletterArticleMode;
    emailFormat: NewsletterEmailFormat;
  },
) {
  return {
    ...(body.articleMode == null ? {} : { article_mode: settings.articleMode }),
    ...(body.emailFormat == null ? {} : { email_format: settings.emailFormat }),
  };
}

const VALID_FREQUENCIES = new Set<string>(
  NEWSLETTER_CADENCE_OPTIONS.map((option) => option.value),
);
const VALID_EMAIL_FORMATS = new Set<NewsletterEmailFormat>([
  "compact",
  "standard",
]);
const VALID_ARTICLE_MODES = new Set<NewsletterArticleMode>([
  "all_missed",
  "personalized",
]);

export function getValidatedNewsletterSettings(
  body: NewsletterSubscriptionRequest,
): ValidatedNewsletterSettings {
  const sortOrder = body.sortOrder ?? "default";
  if (sortOrder !== "default" && sortOrder !== "category") {
    return { errorMessage: "Newsletter order must be default or category.", status: 400 };
  }
  const rawFrequency: unknown = body.frequency ?? body.preferredFrequency;
  const frequency =
    typeof rawFrequency === "string" ? rawFrequency.trim().toLowerCase() : "";
  const rawEmailFormat = body.emailFormat?.trim().toLowerCase() ?? "standard";
  const emailFormat =
    rawEmailFormat === "grid"
      ? "standard"
      : rawEmailFormat === "list"
        ? "compact"
        : rawEmailFormat;
  const articleMode = body.articleMode?.trim().toLowerCase() ?? "all_missed";

  if (!VALID_EMAIL_FORMATS.has(emailFormat as NewsletterEmailFormat)) {
    return {
      errorMessage: "Email format must be grid or list.",
      status: 400,
    };
  }

  if (!VALID_ARTICLE_MODES.has(articleMode as NewsletterArticleMode)) {
    return {
      errorMessage: "Article mode must be personalized or all_missed.",
      status: 400,
    };
  }

  if (!VALID_FREQUENCIES.has(frequency)) {
    return {
      errorMessage: "Frequency must be daily or weekly.",
      status: 400,
    };
  }

  return {
    articleMode: articleMode as NewsletterArticleMode,
    sortOrder,
    customFrequency: null,
    emailFormat: emailFormat as NewsletterEmailFormat,
    frequency: frequency as NewsletterCadence,
    status: 200,
  };
}

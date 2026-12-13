import {
  getRequestedContentColumns,
  getValidatedNewsletterSettings,
  type NewsletterSubscriptionRequest,
} from "@/lib/newsletter-subscription-settings";
import { logApiError, logApiInfo } from "@/lib/api-logging";
import { rejectUnsafeRequest } from "@/lib/request-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  NewsletterArticleMode,
  NewsletterEmailFormat,
  NewsletterFrequency,
  NewsletterSortOrder,
} from "@/lib/types";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.id || !user.email) {
      return NextResponse.json(
        { message: "You must be logged in to manage newsletter settings." },
        { status: 401 },
      );
    }

    const body = (await request.json()) as NewsletterSubscriptionRequest;
    const validatedSettings = getValidatedNewsletterSettings(body);

    if ("errorMessage" in validatedSettings) {
      return NextResponse.json(
        { message: validatedSettings.errorMessage },
        { status: validatedSettings.status },
      );
    }

    return await upsertNewsletterSubscription({
      actionLabel: "POST",
      articleMode: validatedSettings.articleMode,
      sortOrder: validatedSettings.sortOrder,
      customFrequency: validatedSettings.customFrequency,
      emailFormat: validatedSettings.emailFormat,
      frequency: validatedSettings.frequency,
      requestedContent: getRequestedContentColumns(body, validatedSettings),
      successMessage: "You are subscribed. Your first email goes out with the next daily send that has new stories.",
      supabase,
      userEmail: user.email,
      userId: user.id,
    });
  } catch (error) {
    logApiError("[newsletter-subscriptions][post][error]", error);
    return NextResponse.json(
      { message: "Unable to process this request." },
      { status: 400 },
    );
  }
}

export async function PUT(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return NextResponse.json(
        { message: "You must be logged in to manage newsletter settings." },
        { status: 401 },
      );
    }

    const body = (await request.json()) as NewsletterSubscriptionRequest;
    const validatedSettings = getValidatedNewsletterSettings(body);

    if ("errorMessage" in validatedSettings) {
      return NextResponse.json(
        { message: validatedSettings.errorMessage },
        { status: validatedSettings.status },
      );
    }

    return await upsertNewsletterSubscription({
      actionLabel: "PUT",
      articleMode: validatedSettings.articleMode,
      sortOrder: validatedSettings.sortOrder,
      customFrequency: validatedSettings.customFrequency,
      emailFormat: validatedSettings.emailFormat,
      frequency: validatedSettings.frequency,
      requestedContent: getRequestedContentColumns(body, validatedSettings),
      successMessage: "Newsletter settings updated.",
      supabase,
      userEmail: user.email,
      userId: user.id,
    });
  } catch (error) {
    logApiError("[newsletter-subscriptions][put][error]", error);
    return NextResponse.json(
      { message: "Unable to process this request." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return NextResponse.json(
        { message: "You must be logged in to manage newsletter settings." },
        { status: 401 },
      );
    }

    const { error } = await supabase
      .from("newsletter_subscriptions")
      .update({
        custom_frequency: null,
        is_active: false,
      })
      .eq("user_id", user.id)
      .eq("email", user.email.toLowerCase());

    if (error) {
      logApiError("[newsletter-subscriptions][delete][update]", error, {
        userId: user.id,
      });

      return NextResponse.json(
        {
          message: "Unable to unsubscribe right now.",
        },
        { status: 500 },
      );
    }

    logApiInfo("[newsletter-subscriptions][delete]", {
      userId: user.id,
    });

    return NextResponse.json({
      message: "You have been unsubscribed from newsletter emails.",
    });
  } catch (error) {
    logApiError("[newsletter-subscriptions][delete][error]", error);
    return NextResponse.json(
      { message: "Unable to process this request." },
      { status: 400 },
    );
  }
}

async function upsertNewsletterSubscription({
  actionLabel,
  articleMode,
  sortOrder,
  customFrequency,
  emailFormat,
  frequency,
  requestedContent,
  successMessage,
  supabase,
  userEmail,
  userId,
}: {
  actionLabel: "POST" | "PUT";
  articleMode: NewsletterArticleMode;
  sortOrder: NewsletterSortOrder;
  customFrequency: string | null;
  emailFormat: NewsletterEmailFormat;
  frequency: NewsletterFrequency;
  requestedContent: ReturnType<typeof getRequestedContentColumns>;
  successMessage: string;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  userEmail: string;
  userId: string;
}) {
  const normalizedEmail = userEmail.toLowerCase();
  const { data: existingSubscription, error: lookupError } = await supabase
    .from("newsletter_subscriptions")
    .select("id, is_active")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (lookupError) {
    logApiError(
      `[newsletter-subscriptions][${actionLabel.toLowerCase()}][lookup]`,
      lookupError,
      { userId },
    );

    return NextResponse.json(
      { message: "Unable to load your newsletter subscription right now." },
      { status: 500 },
    );
  }

  if (existingSubscription?.is_active) {
    if (actionLabel === "PUT") {
      const { error: updateError } = await supabase
        .from("newsletter_subscriptions")
        .update({
          article_mode: articleMode,
          sort_order: sortOrder,
          custom_frequency: customFrequency,
          email_format: emailFormat,
          frequency,
          is_active: true,
          updated_at: new Date().toISOString(),
          user_id: userId,
        })
        .eq("id", existingSubscription.id);

      if (updateError) {
        logApiError(
          `[newsletter-subscriptions][${actionLabel.toLowerCase()}][update]`,
          updateError,
          { userId },
        );

        return NextResponse.json(
          { message: "Unable to update newsletter settings right now." },
          { status: 500 },
        );
      }

      logApiInfo(`[newsletter-subscriptions][${actionLabel.toLowerCase()}]`, {
        action: "update",
        articleMode,
        emailFormat,
        frequency,
        userId,
      });

      return NextResponse.json({
        message: successMessage,
      });
    }

    return NextResponse.json(
      { message: "This account is already subscribed." },
      { status: 409 },
    );
  }

  if (existingSubscription) {
    const { error: reactivateError } = await supabase
      .from("newsletter_subscriptions")
      .update({
        ...requestedContent,
        sort_order: sortOrder,
        custom_frequency: customFrequency,
        frequency,
        is_active: true,
        updated_at: new Date().toISOString(),
        user_id: userId,
      })
      .eq("id", existingSubscription.id);

    if (reactivateError) {
      logApiError(
        `[newsletter-subscriptions][${actionLabel.toLowerCase()}][reactivate]`,
        reactivateError,
        { userId },
      );

      return NextResponse.json(
        { message: "Unable to restore your newsletter subscription right now." },
        { status: 500 },
      );
    }

    logApiInfo(`[newsletter-subscriptions][${actionLabel.toLowerCase()}]`, {
      action: "reactivate",
      articleMode,
      emailFormat,
      frequency,
      userId,
    });

    return NextResponse.json({
      message: actionLabel === "POST" ? "You have been resubscribed." : successMessage,
    });
  }

  const { error: insertError } = await supabase.from("newsletter_subscriptions").insert({
    article_mode: articleMode,
    sort_order: sortOrder,
    custom_frequency: customFrequency,
    email: normalizedEmail,
    email_format: emailFormat,
    frequency,
    is_active: true,
    user_id: userId,
  });

  if (insertError) {
    logApiError(
      `[newsletter-subscriptions][${actionLabel.toLowerCase()}][insert]`,
      insertError,
      { userId },
    );

    return NextResponse.json(
      { message: "Unable to save your newsletter sign-up right now." },
      { status: 500 },
    );
  }

  logApiInfo(`[newsletter-subscriptions][${actionLabel.toLowerCase()}]`, {
    action: "insert",
    articleMode,
    emailFormat,
    frequency,
    userId,
  });

  return NextResponse.json({
    message: successMessage,
  });
}

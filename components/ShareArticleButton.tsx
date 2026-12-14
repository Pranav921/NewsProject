"use client";

import { trackEvent } from "@/lib/analytics";
import type { NewsItem } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

type ShareArticleButtonProps = {
  article: NewsItem;
  appearance?: "dark" | "light";
  desktopPlacement?: "adjacent" | "stacked";
  fullWidth?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  reserveOpenSpace?: boolean;
};

type ShareStatus = {
  message: string;
  tone: "error" | "success";
} | null;

function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(value);
  }

  const fallbackInput = document.createElement("textarea");
  fallbackInput.value = value;
  fallbackInput.setAttribute("readonly", "true");
  fallbackInput.style.position = "absolute";
  fallbackInput.style.left = "-9999px";
  document.body.appendChild(fallbackInput);
  fallbackInput.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(fallbackInput);
  return copied ? Promise.resolve() : Promise.reject(new Error("Copy failed"));
}

function ShareTriggerIcon() {
  return (
    <svg aria-hidden="true" className="h-[14px] w-[14px]" viewBox="0 0 24 24">
      <path
        d="M9 8V5l7 7-7 7v-3.2c-3.8 0-6.1 1.2-8 4.2.8-5.5 4-8.6 8-9Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        fill="none"
      />
    </svg>
  );
}

function ShareXIcon() {
  return (
    <svg aria-hidden="true" className="h-[14px] w-[14px]" viewBox="0 0 24 24">
      <path
        d="M18.9 3H22l-6.78 7.75L23 21h-6.1l-4.79-6.26L6.63 21H3.5l7.26-8.3L1 3h6.26l4.33 5.72L18.9 3Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ShareFacebookIcon() {
  return (
    <svg aria-hidden="true" className="h-[14px] w-[14px]" viewBox="0 0 24 24">
      <path
        d="M13.5 21v-7h2.35l.4-3h-2.75V9.08c0-.87.25-1.46 1.5-1.46H16.4V4.94c-.24-.03-1.08-.1-2.06-.1-2.04 0-3.44 1.25-3.44 3.55V11H8.5v3h2.4v7h2.6Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ShareLinkIcon() {
  return (
    <svg aria-hidden="true" className="h-[14px] w-[14px]" viewBox="0 0 24 24">
      <path
        d="M10.6 13.4a4 4 0 0 0 5.66 0l2.82-2.82a4 4 0 1 0-5.66-5.66L11.8 6.58"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        fill="none"
      />
      <path
        d="M13.4 10.6a4 4 0 0 0-5.66 0l-2.82 2.82a4 4 0 1 0 5.66 5.66l1.6-1.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        fill="none"
      />
    </svg>
  );
}

function ShareIconButton({
  ariaLabel,
  children,
  isDark,
  onClick,
  tone = "neutral",
}: {
  ariaLabel: string;
  children: React.ReactNode;
  isDark: boolean;
  onClick: () => void;
  tone?: "neutral" | "x" | "facebook" | "messages" | "whatsapp" | "more";
}) {
  // The dark tray needs light icons to stay at 3:1 contrast or better.
  const toneClasses = isDark
    ? "text-white"
    : tone === "facebook"
      ? "text-[#1877F2]"
      : "text-[#111111]";

  return (
    <button
      aria-label={ariaLabel}
      role="menuitem"
      tabIndex={-1}
      className={`hit-target inline-flex h-9 w-9 items-center justify-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
        isDark
          ? "border-white/12 bg-white/[0.05] hover:bg-white/10 focus-visible:ring-offset-[#241714]"
          : "border-[var(--border)] bg-white hover:border-[var(--border-strong)] hover:bg-[var(--background)]"
      } ${toneClasses}`}
      title={ariaLabel}
      type="button"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function ShareArticleButton({
  article,
  appearance = "light",
  desktopPlacement = "adjacent",
  fullWidth = false,
  onOpenChange,
  reserveOpenSpace = false,
}: ShareArticleButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<ShareStatus>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const isDark = appearance === "dark";
  const encodedTitle = encodeURIComponent(article.title);
  const encodedUrl = encodeURIComponent(article.link);
  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }

    containerRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (!shareStatus) {
      return;
    }

    const timeoutId = window.setTimeout(() => setShareStatus(null), 2200);
    return () => window.clearTimeout(timeoutId);
  }, [shareStatus]);

  function openExternalShare(url: string, channel: string) {
    trackEvent("article_share_channel_click", {
      article_link: article.link,
      article_source: article.source,
      article_title: article.title,
      channel,
    });
    window.open(url, "_blank", "noopener,noreferrer");
    closeMenu();
  }

  function closeMenu() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    // Tab leaves the menu from the trigger, so the browser moves on from there.
    if (event.key === "Tab") {
      closeMenu();
      return;
    }

    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (current + 1) % items.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (current - 1 + items.length) % items.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : null;

    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }

  async function handleCopyLink() {
    closeMenu();
    try {
      await copyText(article.link);
    } catch {
      setShareStatus({ message: "Couldn't copy link", tone: "error" });
      return;
    }
    setShareStatus({
      message: "Article link copied.",
      tone: "success",
    });
    trackEvent("article_share_channel_click", {
      article_link: article.link,
      article_source: article.source,
      article_title: article.title,
      channel: "copy",
    });
  }

  async function handleNativeShare() {
    if (!canNativeShare) {
      return;
    }

    closeMenu();

    try {
      await navigator.share({
        title: article.title,
        text: article.title,
        url: article.link,
      });
      trackEvent("article_share_channel_click", {
        article_link: article.link,
        article_source: article.source,
        article_title: article.title,
        channel: "native",
      });
    } catch {
      // User cancellation is fine here.
    }
  }

  function isCurrentlyMobileViewport() {
    if (typeof window === "undefined") {
      return false;
    }

    return window.matchMedia("(max-width: 767px)").matches;
  }

  const triggerClasses = isDark
    ? `${fullWidth ? "w-full" : ""} hit-target inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-white/14 bg-white/8 px-3 py-2 text-[var(--hero-headline)] transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--hero-dark)]`
    : `${fullWidth ? "md:w-full" : ""} hit-target inline-flex min-h-8 min-w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-white px-[10px] py-[4px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2`;

  // The lead card clips overflow and its actions sit at its foot, so open upward.
  const trayClasses = isDark
    ? "absolute bottom-[calc(100%+8px)] left-0 z-30 rounded-[12px] border border-white/12 bg-[#241714] p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.32)]"
    : desktopPlacement === "stacked"
      ? "absolute bottom-[calc(100%+8px)] left-1/2 z-30 -translate-x-1/2 rounded-[12px] border border-[var(--border)] bg-white p-1.5 shadow-[0_14px_32px_rgba(26,24,20,0.10)]"
      : "absolute bottom-[calc(100%+8px)] left-1/2 z-30 -translate-x-1/2 rounded-[12px] border border-[var(--border)] bg-white p-1.5 shadow-[0_14px_32px_rgba(26,24,20,0.10)] md:bottom-1/2 md:left-[calc(100%+8px)] md:translate-x-0 md:translate-y-1/2";

  return (
    <div
      className={`relative ${fullWidth ? "md:w-full" : ""} ${
        reserveOpenSpace && isOpen ? "md:mt-[52px]" : ""
      }`}
      ref={containerRef}
    >
      <button
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`Share: ${article.title}`}
        className={triggerClasses}
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          // Safari does not focus a clicked button; closing from here must keep focus on it.
          event.currentTarget.focus();
          trackEvent("article_share_open", {
            article_link: article.link,
            article_source: article.source,
            article_title: article.title,
          });
          setIsOpen((currentValue) => !currentValue);
        }}
      >
        <ShareTriggerIcon />
      </button>

      {shareStatus ? (
        <p
          className={`absolute z-30 min-w-[152px] rounded-[8px] px-3 py-2 text-xs shadow-[0_10px_26px_rgba(26,24,20,0.16)] ${
            isDark
              ? "bottom-[calc(100%+8px)] left-0"
              : "right-0 top-[calc(100%+8px)] md:left-0 md:right-auto md:top-auto md:bottom-[calc(100%+8px)]"
          } ${
            shareStatus.tone === "success"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border border-rose-200 bg-rose-50 text-rose-700"
          }`}
          aria-live="polite"
        >
          {shareStatus.message}
        </p>
      ) : null}

      {isOpen ? (
        <div
          className={`${trayClasses} max-w-[184px] md:max-w-none`}
          aria-label="Share options"
          role="menu"
          onKeyDown={handleMenuKeyDown}
        >
          <div className="flex items-center gap-2 md:gap-1.5" role="none">
            <ShareIconButton
              ariaLabel="Share to X"
              isDark={isDark}
              tone="x"
              onClick={() =>
                openExternalShare(
                  `https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`,
                  "x",
                )
              }
            >
              <ShareXIcon />
            </ShareIconButton>
            <ShareIconButton
              ariaLabel="Share to Facebook"
              isDark={isDark}
              tone="facebook"
              onClick={() =>
                openExternalShare(
                  `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
                  "facebook",
                )
              }
            >
              <ShareFacebookIcon />
            </ShareIconButton>
            <ShareIconButton
              ariaLabel="Copy article link"
              isDark={isDark}
              tone="neutral"
              onClick={() => {
                void handleCopyLink();
              }}
            >
              <ShareLinkIcon />
            </ShareIconButton>
            {canNativeShare && isCurrentlyMobileViewport() ? (
              <ShareIconButton
                ariaLabel="More share options"
                isDark={isDark}
                tone="more"
                onClick={() => {
                  void handleNativeShare();
                }}
              >
                <ShareTriggerIcon />
              </ShareIconButton>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

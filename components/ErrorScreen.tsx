import { BrandIcon } from "@/components/BrandLogo";
import Link from "next/link";

type ErrorScreenProps = {
  message: string;
  onRetry?: () => void;
  title: string;
};

/** The branded page behind the 404 and error boundaries. It never shows error details. */
export function ErrorScreen({ message, onRetry, title }: ErrorScreenProps) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-1 flex-col items-center justify-center bg-[var(--background)] px-4 py-10 text-center">
      <div className="editorial-page-card w-full p-6 sm:p-8">
        <div className="flex items-center justify-center gap-3">
          <BrandIcon className="h-8 w-8 rounded-[0.7rem] object-contain" />
          <p className="text-[17px] font-semibold tracking-tight text-[var(--foreground)]">Kicker News</p>
        </div>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--foreground)]">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--text-sub)]">{message}</p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {onRetry ? (
            <button
              className="editorial-primary-button inline-flex min-h-11 items-center justify-center px-5 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              type="button"
              onClick={onRetry}
            >
              Try again
            </button>
          ) : null}
          <Link
            className="editorial-outline-button inline-flex min-h-11 items-center justify-center px-5 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            href="/"
          >
            Go to the homepage
          </Link>
        </div>
      </div>
    </main>
  );
}

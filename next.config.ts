import path from "node:path";
import type { NextConfig } from "next";

// `npm run dev` and the backend browser tests each need their own build folder.
const e2eDistDir = process.env.NODE_ENV === "test" ? process.env.KICKER_NEWS_E2E_DIST_DIR : undefined;

// Sent with every response. There is no script-src: inline Next scripts would need
// nonces. HSTS is set on the domain in Vercel; see docs/readiness/PRODUCTION_READINESS.md.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  ...(e2eDistDir ? { distDir: e2eDistDir } : {}),
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    // Point Turbopack at this app folder so it does not walk up to unrelated
    // lockfiles outside the project and fail the build on Windows permissions.
    root: path.join(__dirname),
  },
  experimental: {
    // Next 16.4+ adds upgrade reminders to `next dev` and `next build`, with its
    // own block in AGENTS.md. Off, as before the upgrade; see docs/readiness/UPGRADES.md.
    agentUpgrade: false,
  },
};

// Source maps and Sentry releases are produced only by builds running on Vercel.
// The Sentry bundler plugin also loads a local `.env.sentry-build-plugin` token by
// itself (overriding process.env), so local and CI builds must opt out explicitly
// instead of relying on SENTRY_* variables being absent.
const isVercelBuild = process.env.VERCEL === "1";

// Loading `@sentry/nextjs` takes seconds, so only builds that can use the plugin pay for it.
export function shouldUseSentryBuildPlugin(env: Record<string, string | undefined>): boolean {
  return env.VERCEL === "1" || Boolean(env.SENTRY_AUTH_TOKEN) || Boolean(env.NEXT_PUBLIC_SENTRY_DSN);
}

const sentryBuildOptions = {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !isVercelBuild },
  release: { create: isVercelBuild, finalize: isVercelBuild },
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  tunnelRoute: "/monitoring",

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
};

async function withSentryBuildPlugin(): Promise<NextConfig> {
  const { withSentryConfig } = await import("@sentry/nextjs");
  return withSentryConfig(nextConfig, sentryBuildOptions);
}

export default shouldUseSentryBuildPlugin(process.env) ? withSentryBuildPlugin : nextConfig;

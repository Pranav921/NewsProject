import { PublicPageShell } from "@/components/PublicPageShell";
import { SingleUseSubmitButton } from "@/components/SingleUseSubmitButton";
import { LINK_EXPIRED_PATH, readConfirmLink, safeNextPath } from "@/lib/auth-redirect";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Finish with your email link", robots: { index: false } };

const CONFIRM_EMAIL = {
  heading: "Confirm your email",
  description: "The button below confirms your email address and signs you in.",
  button: "Confirm your email",
};
const CONTINUE = {
  heading: "Continue to Kicker News",
  description: "The button below finishes using your email link and signs you in.",
  button: "Continue",
};
const WORDING = {
  signup: CONFIRM_EMAIL,
  email: CONFIRM_EMAIL,
  recovery: {
    heading: "Reset your password",
    description: "The button below signs you in and takes you to set a new password.",
    button: "Continue to reset your password",
  },
  email_change: {
    heading: "Confirm your new email",
    description: "The button below confirms the new email address for your account.",
    button: "Confirm your new email",
  },
  code: CONTINUE,
};

type ConfirmPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Mail scanners open emailed links, so this page verifies nothing. Its form does.
export default async function ConfirmPage({ searchParams }: ConfirmPageProps) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(name, first);
  }

  const link = readConfirmLink(params);
  if (!link) redirect(LINK_EXPIRED_PATH);

  const { heading, description, button } = WORDING["code" in link ? "code" : link.type];
  // Posted in the body, so the token is not logged a second time with the POST's URL.
  const fields = {
    ...("code" in link ? { code: link.code } : { token_hash: link.tokenHash, type: link.type }),
    next: safeNextPath(params.get("next")),
  };

  return (
    <PublicPageShell badge="Account" title={heading} description={description}>
      {/* A plain form, so it works before and without JavaScript, and never submits itself. */}
      <form className="max-w-md" method="post" action="/auth/confirm/verify">
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} name={name} type="hidden" value={value} />
        ))}
        <SingleUseSubmitButton
          className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
          pendingLabel="Please wait..."
        >
          {button}
        </SingleUseSubmitButton>
      </form>
    </PublicPageShell>
  );
}

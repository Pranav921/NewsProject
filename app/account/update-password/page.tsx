import { AccountUnavailablePage } from "@/components/AccountUnavailable";
import { PublicPageShell } from "@/components/PublicPageShell";
import { UpdatePasswordForm } from "@/components/UpdatePasswordForm";
import { hasRecoverySession } from "@/lib/supabase/recovery-session";
import { getPageAuth } from "@/lib/supabase/server";
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set a new password", robots: { index: false } };

export default async function UpdatePasswordPage() {
  const { supabase, user, accountUnavailable } = await getPageAuth();

  if (accountUnavailable) {
    return <AccountUnavailablePage />;
  }

  const canUpdate = Boolean(user) && (await hasRecoverySession(supabase));

  return (
    <PublicPageShell
      badge="Account"
      title="Set a new password"
      description="Choose a new password for your Kicker News account."
    >
      {canUpdate ? (
        <UpdatePasswordForm email={user?.email} />
      ) : (
        <p>
          To set a new password, open the link in your password reset email.{" "}
          <Link className="underline underline-offset-2" href="/#public-auth-panel-login">
            Request a new link
          </Link>
          {user ? " after signing out." : "."}
        </p>
      )}
    </PublicPageShell>
  );
}

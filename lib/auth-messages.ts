// Fixed, plain-language auth wording. Provider messages are never shown to readers:
// they can quote the address or say whether it is registered.
export const WRONG_CREDENTIALS_MESSAGE = "Email or password is incorrect.";
export const UNCONFIRMED_EMAIL_MESSAGE = "Confirm your email before signing in. Check your inbox for the link.";
export const WEAK_PASSWORD_MESSAGE = "Choose a stronger password with at least 8 characters.";
export const RATE_LIMITED_MESSAGE = "Too many attempts. Wait a minute and try again.";
export const GENERIC_AUTH_MESSAGE = "Something went wrong. Try again.";
export const CONFIRMATION_SENT_MESSAGE = "Sign-up successful. Check your email to confirm your account.";
export const RESET_REQUESTED_MESSAGE = "If an account exists for that email, we've sent a reset link.";
export const LINK_EXPIRED_MESSAGE = "This link has expired or was already used. Sign in or request a new link.";
export const EMAIL_CONFIRMED_MESSAGE = "Email confirmed";
export const LINK_UNCHECKED_MESSAGE = "We couldn't check your link just now. Open it again from the email in a few minutes, or request a new link if it keeps failing.";
export const LINK_LIMITED_MESSAGE = "Too many attempts. Wait a minute and open the link again from the email.";

export const MIN_PASSWORD_LENGTH = 8;

export function authErrorResponse(error: { code?: string; status?: number }) {
  if (error.code === "invalid_credentials") return { message: WRONG_CREDENTIALS_MESSAGE, status: 400 };
  if (error.code === "email_not_confirmed") return { message: UNCONFIRMED_EMAIL_MESSAGE, status: 400 };
  if (error.code === "weak_password") return { message: WEAK_PASSWORD_MESSAGE, status: 400 };
  if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") {
    return { message: RATE_LIMITED_MESSAGE, status: 429 };
  }
  return { message: GENERIC_AUTH_MESSAGE, status: 400 };
}

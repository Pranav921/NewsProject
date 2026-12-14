"use client";

import { useEffect, useRef, useState } from "react";

type SingleUseSubmitButtonProps = {
  children: string;
  className: string;
  pendingLabel: string;
};

// Firefox restores a button's script-set `disabled` state on reload and on some Back
// navigations, which hydration does not undo. `autocomplete="off"` stops that.
// Spread, because React's button types leave the attribute out.
const NO_STATE_RESTORE = { autoComplete: "off" };

/** The submit button of a plain form that must be sent once, such as one holding a single-use token. */
export function SingleUseSubmitButton({ children, className, pendingLabel }: SingleUseSubmitButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const form = button.current?.form;
    if (!form) return;
    let sent = false;
    // `submit`, not `click`: disabling the button during its click would cancel the submission.
    const submit = (event: SubmitEvent) => {
      if (sent) event.preventDefault();
      sent = true;
      setPending(true);
    };
    // A page restored from the back/forward cache keeps its state.
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      sent = false;
      setPending(false);
    };
    form.addEventListener("submit", submit);
    window.addEventListener("pageshow", restore);
    return () => {
      form.removeEventListener("submit", submit);
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  return (
    <button {...NO_STATE_RESTORE} aria-busy={pending} className={className} disabled={pending} ref={button} type="submit">
      {pending ? pendingLabel : children}
    </button>
  );
}

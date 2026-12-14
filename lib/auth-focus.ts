// Signing in swaps the whole view, so the request to focus the account control is
// held here until that control mounts. Client-side only.
let pending = false;

export function requestAccountFocus() {
  pending = true;
}

/** Focuses `element` once, if asked to and it is the copy shown at this width. */
export function focusAccountControl(element: HTMLElement | null) {
  if (!pending || !element || element.getClientRects().length === 0) return;
  pending = false;
  element.focus();
}

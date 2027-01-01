// Screen obvious typos without backtracking on long domains.
export function isValidEmail(raw: string): boolean {
  const email = raw.trim();
  if (/[\s\p{Cf}]/u.test(email)) return false;
  const at = email.indexOf("@");
  if (at < 1 || email.indexOf("@", at + 1) !== -1) return false;
  const domain = email.slice(at + 1);
  return (
    domain.includes(".") &&
    !domain.startsWith(".") &&
    !domain.endsWith(".") &&
    !domain.includes("..")
  );
}

/** `email` is already trimmed. */
export const isGuestEmail = (email: string) => email.length <= 320 && isValidEmail(email);

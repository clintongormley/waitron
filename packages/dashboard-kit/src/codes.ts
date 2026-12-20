import { currentLocale, pickLocale } from "./i18n.js";
import { isUnreachableReadError } from "./request.js";
import { GENERIC_ERROR } from "./strings.js";

const messages: Record<string, { en: string; es: string }> = {
  "settings.out_of_date": {
    en: "Someone else saved these settings while you were editing. Save again to replace their change with yours.",
    es: "Otra persona guardó estos ajustes mientras editabas. Vuelve a guardar para sustituir su cambio por el tuyo.",
  },
};

/** Merge a module's code → copy table into the registry. Called at module load. */
export function registerCodeMessages(table: Record<string, { en: string; es: string }>): void {
  Object.assign(messages, table);
}

/** Whether `code` has copy of its own, rather than the fallback `codeMessage` gives it. */
export function hasCodeMessage(code: string): boolean {
  // Inherited prototype members are not registered messages.
  return Object.hasOwn(messages, code);
}

export function codeMessage(code: string, l: string = currentLocale()): string {
  return pickLocale(hasCodeMessage(code) ? messages[code] : GENERIC_ERROR, l);
}

export function readFailureText(
  code: string,
  subject?: string,
  reason = codeMessage(code),
): string {
  if (subject === undefined) return reason;
  return reason && code !== "server.internal" && hasCodeMessage(code)
    ? `${subject} ${reason}`
    : subject;
}

/**
 * Extract the wire error CODE from a rejected value. The dashboard's API client rejects a refused
 * or unreachable request with an object carrying a string `code`; this pulls that code out, falling
 * back to `fallback` (default `server.internal`) when there is no string `code` — a browser
 * `DOMException`'s legacy `code` is a number.
 */
export function codeOf(error: unknown, fallback = "server.internal"): string {
  const code =
    typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : fallback;
}

/** The permission an `authorization.not_permitted` refusal names, if it names one. */
export function refusedPermission(error: unknown): string | undefined {
  const named = (error as { params?: { permission?: unknown } } | null)?.params?.permission;
  return codeOf(error) === "authorization.not_permitted" && typeof named === "string"
    ? named
    : undefined;
}

/** A failed read's words, and whether the box could not be reached at all. */
export function readFailure(
  error: unknown,
  subject?: string,
  reason?: string,
): { message: string; unreachable: boolean } {
  return {
    message: readFailureText(codeOf(error), subject, reason),
    unreachable: isUnreachableReadError(error),
  };
}

export function panelReadFailure(...reads: (ReturnType<typeof readFailure> | undefined)[]) {
  return reads.find((read) => read?.unreachable) ?? reads.find((read) => read !== undefined);
}

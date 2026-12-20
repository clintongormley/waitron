import type * as Shared from "@waitron/shared";

/** Whether the mocked shared list offers Catalan and Valencian; a suite resets it per test. */
export const regionalLocales = { supported: false };

const REGIONAL: readonly string[] = ["ca-ES", "ca-ES-valencia"];

/**
 * For `vi.mock("@waitron/shared", …)`: the shared supported list, plus the two regional tags while
 * `regionalLocales.supported` is set. `resolveActiveLocale` is replaced too, because the real one
 * reads the list inside its own module, where the mock cannot reach.
 */
export function withRegionalLocales(actual: typeof Shared): typeof Shared {
  const isSupportedLocale = ((tag: string | null | undefined) =>
    (regionalLocales.supported && tag != null && REGIONAL.includes(tag)) ||
    actual.isSupportedLocale(tag)) as typeof actual.isSupportedLocale;
  const resolveActiveLocale = ((person: string | null | undefined, venue: string) => {
    if (isSupportedLocale(person)) return person;
    if (isSupportedLocale(venue)) return venue;
    return actual.FALLBACK_LOCALE;
  }) as typeof actual.resolveActiveLocale;
  return { ...actual, isSupportedLocale, resolveActiveLocale };
}

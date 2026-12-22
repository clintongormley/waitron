import type * as Shared from "@waitron/shared";

/** Whether the mocked shared list offers Catalan, Valencian and Galician; a suite resets it per test. */
export const regionalLocales = { supported: false };

const REGIONAL: readonly string[] = ["ca-ES", "ca-ES-valencia", "gl-ES"];

/**
 * For `vi.mock("@waitron/shared", …)`: `isSupportedLocale` and `resolveActiveLocale` also accept
 * `ca-ES`, `ca-ES-valencia` and `gl-ES` while `regionalLocales.supported` is set; `SUPPORTED_LOCALES`,
 * `SUPPORTED_LOCALE_CODES` and `assertSupportedLocale` keep the real list. `resolveActiveLocale` is
 * replaced because the real one calls `isSupportedLocale` inside its own module, where the mock
 * cannot reach.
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

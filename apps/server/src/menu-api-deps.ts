import type { RequiredContentLanguageNote } from "@waitron/country";
import type { Database } from "@waitron/db";
import { holds, type PersonAuthority } from "@waitron/identity";
import type { TrustedClock } from "@waitron/fiscal";
import type { TranslationContext } from "@waitron/menu";
import type { WaitronModule } from "@waitron/module";
import {
  AppError,
  type ContentLanguageRules,
  FALLBACK_LOCALE,
  MENU_TRANSLATION_KINDS,
} from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";

/** Menu and content-language routes. One taxpayer per database, so nothing filters by one. */
export interface MenuApiDeps {
  /** The clock issue reads, so a takeaway-rate edit is dated on the day issue rates meals by. */
  clock: TrustedClock;
  /** The start clock gate the till routes read (`startClockGateHolds`); `takeawayVatDay` refuses
   * `clock.unconfirmed` while it holds. */
  clockUnconfirmed: () => boolean;
  /** The content languages the venue must keep; none when absent. */
  contentLanguageRules?: ContentLanguageRules;
  contentLanguageNote?: RequiredContentLanguageNote | null;
  modules?: readonly WaitronModule[];
  db: Database;
  venueLocale?: string;
  /** Required by the routes that correct a live menu's allergens, which print kitchen slips. */
  venueCfg?: TradingContext;
}

export function translationContextFor(
  deps: Pick<MenuApiDeps, "venueLocale" | "contentLanguageRules" | "modules">,
): TranslationContext {
  return {
    fallbackLanguage: deps.venueLocale ?? FALLBACK_LOCALE,
    required: deps.contentLanguageRules?.required ?? [],
    contributions: deps.modules?.flatMap(({ contentTranslations }) =>
      contentTranslations ? [contentTranslations] : [],
    ),
  };
}

function permissionFor(context: TranslationContext, kind: unknown): string | undefined {
  return kind === "course"
    ? "venue.configure"
    : context.contributions?.find((contribution) => contribution.kind === kind)?.permission;
}

export function translationKindsFor(authority: PersonAuthority, context: TranslationContext) {
  return reviewableTranslationKinds(context, (permission) => holds(authority, permission));
}

export function reviewableTranslationKinds(
  context: TranslationContext,
  has: (permission: string) => boolean,
) {
  return [
    ...MENU_TRANSLATION_KINDS,
    ...(context.contributions ?? []).map(({ kind }) => kind),
  ].filter((kind) => {
    const permission = permissionFor(context, kind);
    return permission === undefined || has(permission);
  });
}

export function requireTranslationPermission(
  authority: PersonAuthority,
  context: TranslationContext,
  kinds: readonly unknown[],
): void {
  for (const kind of kinds) {
    const permission = permissionFor(context, kind);
    if (permission && !holds(authority, permission))
      throw new AppError("authorization.not_permitted", { permission });
  }
}

import type { Transaction } from "@waitron/db";
import { readContentLanguages, readReceiptLanguage } from "@waitron/menu";
import type { ZoneMenuOffer } from "@waitron/module";
import {
  matchLocale,
  newCustomerPresentation,
  newCustomerText,
  parseAcceptLanguage,
  resolveSnapshotText,
  type FrozenOffer,
  type OptionSnapshot,
  type ProductPresentation,
} from "@waitron/shared";
import { sameStaffAnswer } from "./modifier-selection.js";

export async function readGuestLanguage(tx: Transaction, acceptLanguage: string | undefined) {
  const { locale: fallback } = await readReceiptLanguage(tx);
  const languages = await readContentLanguages(tx, fallback);
  const locale = matchLocale(
    parseAcceptLanguage(acceptLanguage),
    languages.languages,
    languages.defaultLanguage,
  );
  return { locale, languages, fallback };
}

/** `name` shows when the offer lacks the product; `saved` stands in for the offer's staff names. */
type Held = {
  name: string;
  saved?: Pick<ProductPresentation, "name" | "variantName">;
  productId: string | null;
};

export function guestLineNames(
  offer: FrozenOffer | ZoneMenuOffer | undefined,
  line: Held & { optionSnapshots?: readonly OptionSnapshot[] | null },
  extras: readonly (Held & { listId: string | null })[],
  { locale, languages, fallback }: Awaited<ReturnType<typeof readGuestLanguage>>,
) {
  const variant = offer?.variants.find((v) => v.id === line.productId);
  const sold = offer &&
    (variant || offer.productId === line.productId) && {
      ...offer,
      variantName: variant?.name ?? null,
      variantCustomerName: variant?.customerName ?? null,
      variantKitchenName: variant?.kitchenName ?? null,
    };
  const nameOf = ({ name, saved }: Held, offered: ProductPresentation | false | undefined) => {
    if (!offered) return name;
    // A variant extra's saved name is one joined text, which cannot stand in for either half.
    const halves = saved && !saved.variantName === !offered.variantName ? saved : {};
    return newCustomerPresentation({ ...offered, ...halves }, locale, languages);
  };
  const modifiers = offer?.offeredModifiers ?? [];
  return {
    name: nameOf(line, sold),
    options: (line.optionSnapshots ?? []).map((o) => {
      const list = modifiers.find((l) => l.id === o.listId);
      const label =
        list?.kind === "options" && list.labels.find((l) => sameStaffAnswer(o, list, l.name));
      const saved = resolveSnapshotText(o.labelCustomerName ?? o.labelName, locale, fallback);
      return newCustomerText(label ? label.customerName : null, saved, locale, languages);
    }),
    extras: extras.map((extra) => {
      const list = modifiers.find((l) => l.id === extra.listId);
      const item =
        list?.kind === "extras" && list.items.find((i) => i.productId === extra.productId);
      return nameOf(extra, item && item.presentation);
    }),
  };
}

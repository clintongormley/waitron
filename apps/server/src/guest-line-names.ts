import type { Transaction } from "@waitron/db";
import { readContentLanguages, readReceiptLanguage } from "@waitron/menu";
import {
  matchLocale,
  newCustomerPresentation,
  newCustomerText,
  parseAcceptLanguage,
  resolveSnapshotText,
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

type Names = Pick<ProductPresentation, "name" | "customerName" | "kitchenName">;
type SoldOffer = Names & {
  productId: string;
  variants: readonly (Names & { id: string })[];
  offeredModifiers: readonly (Names & { id: string } & (
      | { kind: "options"; labels: readonly Names[] }
      | {
          kind: "extras";
          items: readonly { productId: string; presentation: Readonly<ProductPresentation> }[];
        }
    ))[];
};

/** `name` on the line and on each extra is the saved one, kept where the offer has none. */
export function guestLineNames(
  offer: SoldOffer | undefined,
  line: {
    name: string;
    productId: string | null;
    optionSnapshots?: readonly OptionSnapshot[] | null;
  },
  extras: readonly { name: string; productId: string | null; listId: string | null }[],
  { locale, languages, fallback }: Awaited<ReturnType<typeof readGuestLanguage>>,
) {
  const variant = offer?.variants.find((v) => v.id === line.productId);
  const modifiers = offer?.offeredModifiers ?? [];
  return {
    name:
      offer && (variant || offer.productId === line.productId)
        ? newCustomerPresentation(
            {
              ...offer,
              variantName: variant?.name ?? null,
              variantCustomerName: variant?.customerName ?? null,
              variantKitchenName: variant?.kitchenName ?? null,
            },
            locale,
            languages,
          )
        : line.name,
    options: (line.optionSnapshots ?? []).map((o) => {
      const list = modifiers.find((l) => l.id === o.listId);
      const label =
        list?.kind === "options"
          ? list.labels.find((l) => sameStaffAnswer(o, list, l.name))
          : undefined;
      const saved = resolveSnapshotText(o.labelCustomerName ?? o.labelName, locale, fallback);
      return newCustomerText(label?.customerName ?? null, saved, locale, languages);
    }),
    extras: extras.map(({ name, productId, listId }) => {
      const list = modifiers.find((l) => l.id === listId);
      const item = list?.kind === "extras" && list.items.find((i) => i.productId === productId);
      return item ? newCustomerPresentation(item.presentation, locale, languages) : name;
    }),
  };
}

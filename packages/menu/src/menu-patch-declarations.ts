import type { MenuDocument } from "@waitron/shared";
import {
  extraDeclarationValues,
  productDeclarationValues,
  type DeclarationValues,
} from "./declaration-values.js";
import { canonicalJson, documentSetMenuOffers } from "./menu-document.js";
import type { MenuPatchTarget } from "./menu-patch-types.js";

/** The declarations a dish, variant or extra copy holds. */
function copyDeclarations(kind: MenuPatchTarget["kind"], copy: object): Record<string, unknown> {
  const keys = Object.keys(declarationsFor(kind, productDeclarationValues()));
  return Object.fromEntries(keys.map((key) => [key, (copy as Record<string, unknown>)[key]]));
}

/** A product's values as a dish, variant or extra copy of it holds them. */
export function declarationsFor(
  kind: MenuPatchTarget["kind"],
  values: DeclarationValues,
): Record<string, unknown> {
  return kind === "extra" ? extraDeclarationValues(values) : { ...values };
}

export interface DeclarationCopy {
  productId: string;
  holder: object;
  values: Record<string, unknown>;
  /** What a declarations change corrects: the same in every version, whatever offer ids it holds. */
  subject: string;
  target: MenuPatchTarget;
  /** A variant's dish, whose declarations change takes the variant too. */
  dish?: DeclarationCopy;
}

const subjectOf = (target: MenuPatchTarget, productId: string): string =>
  `${target.kind}/${target.kind === "extra" ? target.listId : ""}/${productId}`;

/** Every dish, variant and extra copy the document holds, ordinary dishes' before set menus'. */
export function declarationCopies(document: MenuDocument): DeclarationCopy[] {
  return [...Object.values(document.offers), ...documentSetMenuOffers(document)].flatMap(
    (offer): DeclarationCopy[] => {
      const copy = (target: MenuPatchTarget, productId: string, holder: { name: string }) => ({
        subject: subjectOf(target, productId),
        productId,
        holder,
        target,
        values: copyDeclarations(target.kind, holder),
      });
      const dish = copy({ kind: "offer", menuItemId: offer.id }, offer.productId, offer);
      return [
        dish,
        ...offer.variants.map((variant) => {
          const { id } = variant;
          const target = { kind: "variant", menuItemId: offer.id, variantId: id } as const;
          return { ...copy(target, id, variant), dish };
        }),
        ...offer.offeredModifiers.flatMap((list) =>
          list.kind === "extras"
            ? list.items.map((item) => {
                const { productId } = item;
                return copy({ kind: "extra", listId: list.id, productId }, productId, item);
              })
            : [],
        ),
      ];
    },
  );
}

/** A scheduled copy starts ticked only when all its live copies agree. */
export function liveDeclarations(live: MenuDocument) {
  const found = new Map<string, string | null>();
  for (const { subject, values } of declarationCopies(live)) {
    const held = canonicalJson(values);
    found.set(subject, found.has(subject) && found.get(subject) !== held ? null : held);
  }
  return found;
}

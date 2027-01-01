import { AppError, decimal, isAppError, toScale, type ContentLanguages } from "@waitron/shared";
import "./errors.js";
import type { DocumentMember, MenuDocument } from "@waitron/shared";
import { PATCH_FIELDS, type MenuPatchChange, type MenuPatchTarget } from "./menu-patch-types.js";
import { isProductPrice } from "./price-limits.js";
import {
  mergeOptionalTranslations,
  validateOptionalTranslations,
} from "./optional-translations.js";

type Copy = Record<string, unknown>;

const asCopies = (values: readonly object[]): Copy[] => values as Copy[];

/** Every copy of the target that takes a change to the field, the key holding its price, the key
 * mirroring that price when the menu sets one, and whether its presentation repeats its wording. */
interface Located {
  copies: Copy[];
  priceKey?: "unitPrice" | "price";
  priceMirror?: "grossPrice" | "menuPrice";
  presentation?: true;
}

const WORDING = new Set(["name", "customerName", "kitchenName"]);

const TRANSLATED = new Set(["customerName", "names", "description"]);

function invalid(change: number, field: string, reason?: string): AppError<"menu_patch.invalid"> {
  return new AppError(
    "menu_patch.invalid",
    reason === undefined ? { change, field } : { change, field, reason },
  );
}

function refusalFrom(error: unknown, change: number, field: string): AppError {
  if (!isAppError(error)) throw error;
  return invalid(change, field, error.code);
}

function checkedValue(change: number, field: string, value: unknown): unknown {
  switch (field) {
    case "name":
    case "internalName":
      if (typeof value !== "string" || value.trim() === "") throw invalid(change, field);
      return value.trim();
    case "kitchenName":
      if (value === null) return null;
      if (typeof value !== "string") throw invalid(change, field);
      return value.trim() === "" ? null : value.trim();
    case "image":
      if (value === null) return null;
      if (typeof value !== "string" || value.trim() === "") throw invalid(change, field);
      return value.trim();
    case "price":
      if (typeof value !== "string" || !isProductPrice(value)) throw invalid(change, field);
      return value;
    default:
      // customerName, names and description: the field table admits nothing else.
      if (value === null) return null;
      try {
        validateOptionalTranslations(value);
      } catch (error) {
        throw refusalFrom(error, change, field);
      }
      return value;
  }
}

export function parseMenuPatch(body: unknown): MenuPatchChange[] {
  if (!Array.isArray(body)) throw new AppError("management.request_invalid", { field: "changes" });
  return body.map((change: MenuPatchChange | null, index) => {
    if (!change?.target) throw invalid(index, "target");
    const { target, field, value } = change;
    // Older windows can still send declaration changes. Reject the whole patch in that case.
    if (!Object.hasOwn(PATCH_FIELDS, target.kind) || !PATCH_FIELDS[target.kind].includes(field))
      throw invalid(index, "field");
    return { target, field, value: checkedValue(index, field, value) };
  });
}

function sectionCopies(members: readonly DocumentMember[], sectionId: string): Copy[] {
  return members.flatMap((member): Copy[] =>
    member.kind === "section"
      ? [
          ...(member.sectionId === sectionId ? [member as Copy] : []),
          ...sectionCopies(member.members, sectionId),
        ]
      : [],
  );
}

function locate(
  document: MenuDocument,
  target: MenuPatchTarget,
  field: string,
): Located | undefined {
  const setMenuOffers = () =>
    Object.values(document.setMenus ?? {}).flatMap((copy) => Object.values(copy.offers));
  const modifiers = () =>
    [...Object.values(document.offers), ...setMenuOffers()].flatMap(
      (offer) => offer.offeredModifiers,
    );
  const offersOf = (menuItemId: string) => {
    // The id comes from the request: an inherited key such as "__proto__" names no dish.
    const ordinary = Object.hasOwn(document.offers, menuItemId)
      ? document.offers[menuItemId]
      : undefined;
    // A set menu's dish or variant price is its surcharge, set on the set menu.
    if (field === "price") return ordinary === undefined ? [] : [ordinary];
    const copies = setMenuOffers();
    const selected = ordinary ?? copies.find(({ id }) => id === menuItemId);
    if (selected === undefined) return [];
    return [
      selected,
      ...copies.filter((offer) => offer !== selected && offer.productId === selected.productId),
    ];
  };
  let located: Located;
  switch (target.kind) {
    case "offer": {
      const offers = offersOf(target.menuItemId).filter(
        (offer) => field !== "price" || offer.variants.length === 0,
      );
      located = {
        copies: offers,
        priceKey: "unitPrice",
        priceMirror: "grossPrice",
      };
      break;
    }
    case "variant": {
      located = {
        copies: offersOf(target.menuItemId).flatMap((offer) =>
          offer.variants.filter(({ id }) => id === target.variantId),
        ),
        priceKey: "unitPrice",
        priceMirror: "menuPrice",
      };
      break;
    }
    case "extra":
      located = {
        copies: asCopies(
          modifiers().flatMap((list) =>
            list.kind === "extras" && list.id === target.listId
              ? list.items.filter((item) => item.productId === target.productId)
              : [],
          ),
        ),
        priceKey: "price",
        presentation: true,
      };
      break;
    case "option_label":
      located = {
        copies: modifiers().flatMap((list) =>
          list.kind === "options" && list.id === target.listId
            ? list.labels.filter((label) => label.id === target.labelId)
            : [],
        ),
      };
      break;
    case "list":
      located = {
        copies: modifiers().filter(
          (list) => list.kind === target.listKind && list.id === target.listId,
        ),
      };
      break;
    case "section":
      located = {
        copies: sectionCopies(document.root.members, target.sectionId),
      };
  }
  return located.copies.length === 0 ? undefined : located;
}

export function patchFieldValue(
  document: MenuDocument,
  target: MenuPatchTarget,
  field: string,
): unknown {
  if (!PATCH_FIELDS[target.kind].includes(field)) return undefined;
  const located = locate(document, target, field);
  if (!located) return undefined;
  return located.copies[0]![field === "price" ? located.priceKey! : field];
}

/** A patched copy of `document`, which is never changed and may be deep-frozen. */
export function applyMenuPatch(
  document: MenuDocument,
  changes: readonly MenuPatchChange[],
  languages: ContentLanguages,
): { document: MenuDocument; skipped: number[] } {
  const skipped: number[] = [];
  const patched = structuredClone(document);
  changes.forEach(({ target, field, value }, index) => {
    const located = locate(patched, target, field);
    if (located === undefined) {
      skipped.push(index);
      return;
    }
    for (const copy of located.copies as Copy[]) {
      if (TRANSLATED.has(field)) {
        const merged = mergeOptionalTranslations(
          copy[field] as Record<string, string> | null,
          value as Record<string, string> | null,
          // Only supplied keys replace live text. An explicit blank clears that language.
          value === null ? languages : { ...languages, languages: Object.keys(value as Copy) },
        );
        copy[field] = merged === null && field === "names" ? {} : merged;
      } else if (field === "price") {
        const price = toScale(decimal(value as string), 2);
        copy[located.priceKey!] = price;
        if (located.priceMirror !== undefined && copy[located.priceMirror] !== null)
          copy[located.priceMirror] = price;
      } else {
        copy[field] = value;
      }
      if (located.presentation && WORDING.has(field))
        copy.presentation = {
          name: copy.name,
          customerName: copy.customerName,
          kitchenName: copy.kitchenName,
          variantName: null,
          variantCustomerName: null,
          variantKitchenName: null,
        };
    }
  });
  return { document: patched, skipped };
}

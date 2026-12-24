import { takesExtras } from "../unit-extras.js";
import type { ContentLanguages } from "../content-languages.js";
import { matchLanguage } from "../language-match.js";
import { ALLERGEN_CODES, type ProductAllergens } from "./allergens.js";
import { DIETARY_LABELS, type DietaryLabel } from "./dietary-declarations.js";
import { menuPriceRange, resolveMenuText } from "./customer-menu-presentation.js";
import type {
  DocumentMember,
  FrozenOffer,
  MenuDocument,
  PublishedSetMenu,
} from "./menu-document-types.js";

export interface GuestDeclarations {
  allergens: ProductAllergens | null;
  dietary: DietaryLabel[];
}
type GuestMeasure = Pick<FrozenOffer["unit"], "id" | "precision" | "hardwareUnit">;

function measurement(unit: FrozenOffer["unit"]) {
  const { id, precision, hardwareUnit } = unit;
  return takesExtras(unit) ? {} : { measure: { id, precision, hardwareUnit } };
}

export interface GuestChoice extends GuestDeclarations {
  name: string;
  price: string;
  unit: string;
}
export type GuestModifier =
  | {
      kind: "extras";
      listId?: string;
      minPicks?: number;
      maxPicks?: number | null;
      name: string;
      items: (GuestChoice & {
        productId?: string;
        maxQuantity?: number | null;
        portion: string;
        preselected: boolean;
        servingUnit?: string;
      })[];
    }
  | {
      kind: "options";
      listId?: string;
      labelIds?: string[];
      defaultLabelId?: string | null;
      name: string;
      labels: string[];
    };
export type GuestMember =
  | {
      kind: "section";
      name: string;
      members: GuestMember[];
      printSectionId?: string;
    }
  | {
      kind: "set_menu";
      setMenuId?: string;
      name: string;
      price: string;
      lines: {
        count: number;
        courses: string[];
        courseIds?: string[];
        choices: (GuestChoice & {
          menuItemId?: string;
          productId?: string;
          variantId?: string | null;
          modifiers?: GuestModifier[];
          countsAsCourseId?: string;
        })[];
      }[];
    }
  | (GuestDeclarations & {
      kind: "product";
      dishId?: string;
      menuItemId?: string;
      productId?: string;
      counted?: boolean;
      measure?: GuestMeasure;
      name: string;
      description: string;
      image: string | null;
      price: { min: string; max: string };
      unit: string;
      variants: (GuestChoice & { variantId?: string; measure?: GuestMeasure })[];
      modifiers: GuestModifier[];
    });
export interface PublicGuestMenu {
  ordering?: {
    edition: string;
    maxQuantity: number;
    soldOut?: readonly string[];
    soldOutLabels?: readonly string[];
  };
  name: string;
  language: string;
  languages: string[];
  members: GuestMember[];
}

type GuestDish = Extract<GuestMember, { kind: "product" }>;

export function findGuestDish(
  members: readonly GuestMember[],
  matches: (dish: GuestDish) => boolean,
): GuestDish | undefined {
  for (const member of members) {
    if (member.kind === "section") {
      const dish = findGuestDish(member.members, matches);
      if (dish) return dish;
    } else if (member.kind === "product" && matches(member)) return member;
  }
  return undefined;
}

export type CustomerMenuFont = "system" | "serif" | "noto-sans";

export const CUSTOMER_MENU_FONT_MAX_BYTES = 256 * 1024;
export const CUSTOMER_MENU_FONT_HASH = /^[a-f0-9]{64}$/;
export const CUSTOMER_MENU_FONT_FIELDS = ["headingFontFile", "textFontFile"] as const;
export type CustomerMenuFontField = (typeof CUSTOMER_MENU_FONT_FIELDS)[number];
export interface CustomerMenuFontReference {
  readonly hash: string;
  readonly name: string;
}
export type CustomerMenuFontUpload = { readonly name: string; readonly base64: string };

export function isCustomerMenuFontFile(bytes: Uint8Array): boolean {
  const headerSize = 48;
  if (bytes.length <= headerSize || bytes.length > CUSTOMER_MENU_FONT_MAX_BYTES) return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flavor = header.getUint32(4);
  const unpacked = header.getUint32(16);
  const compressed = header.getUint32(20);
  return (
    header.getUint32(0) === 0x774f4632 &&
    (flavor === 0x00010000 || flavor === 0x4f54544f) &&
    header.getUint32(8) === bytes.length &&
    header.getUint16(12) > 0 &&
    unpacked > 0 &&
    unpacked <= 2 * 1024 * 1024 &&
    compressed > 0 &&
    compressed < bytes.length - headerSize
  );
}

export interface CustomerMenuAppearance {
  readonly pageColor?: string;
  readonly textColor?: string;
  readonly headingColor?: string;
  readonly headingFont?: CustomerMenuFont;
  readonly textFont?: CustomerMenuFont;
  readonly uppercaseNames?: boolean;
  readonly dishLines?: boolean;
}

export type CustomerMenuStyleAppearance = CustomerMenuAppearance & {
  readonly logoImage?: string | null;
} & Partial<Record<CustomerMenuFontField, CustomerMenuFontReference | null>>;

export type CustomerMenuStyleInput = Omit<CustomerMenuStyleAppearance, CustomerMenuFontField> &
  Partial<Record<CustomerMenuFontField, CustomerMenuFontUpload | null>>;

export interface CustomerMenuStyle {
  id: string;
  isDefault: boolean;
  name: string;
  appearance: CustomerMenuStyleAppearance;
  affectedMenus: { id: string; name: string }[];
  defaultMenus?: { id: string; name: string }[];
}

export type CustomerMenuStyleCommand =
  { action: "rename"; name: string } | { action: "make-default" } | { action: "delete" };

export type CustomerMenuPreview =
  | { state: "unpublished" }
  | {
      state: "published";
      menu: PublicGuestMenu;
      appearance?: CustomerMenuStyleAppearance;
      printPhotos?: Record<string, { square: string; display: string }>;
    };

export const CUSTOMER_MENU_PHOTO_SIZES = ["none", "small", "large"] as const;
export type CustomerMenuPhotoSize = (typeof CUSTOMER_MENU_PHOTO_SIZES)[number];

export interface CustomerMenuOnlineSettings {
  enabled: boolean;
  address: string | null;
  photos: CustomerMenuPhotoSize;
  styleId: string | null;
}

export function isCustomerMenuAddress(address: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(address) && !address.endsWith("-");
}

export function publicGuestMenu(
  document: MenuDocument | { setId: string; set: PublishedSetMenu },
  config: ContentLanguages,
  requested: string | readonly string[],
  eachUnitId: string,
  mode: "online" | "print" | "shareable" | NonNullable<PublicGuestMenu["ordering"]> = "online",
): PublicGuestMenu {
  const language =
    matchLanguage(typeof requested === "string" ? [requested] : requested, [
      config.defaultLanguage,
      ...config.languages.filter((tag) => tag !== config.defaultLanguage),
    ]) ?? config.defaultLanguage;
  const text = (map: Record<string, string> | null, staff: string | null) =>
    resolveMenuText(map, staff, { kind: "customer", language }, config).text;
  const declarations = (
    allergens: ProductAllergens | null,
    dietary: DietaryLabel[],
  ): GuestDeclarations => ({
    allergens:
      allergens === null
        ? null
        : Object.fromEntries(
            ALLERGEN_CODES.filter((code) => Object.hasOwn(allergens, code)).map((code) => [
              code,
              allergens[code]!.kinds ? { kinds: [...allergens[code]!.kinds!] } : {},
            ]),
          ),
    dietary: DIETARY_LABELS.filter((label) => dietary.includes(label)),
  });
  const unit = (value: {
    id: string;
    abbreviation: Record<string, string>;
    staffAbbreviation: string;
  }) => (value.id === eachUnitId ? "" : text(value.abbreviation, value.staffAbbreviation));
  const choice = (
    offer: Pick<FrozenOffer, "unitPrice" | "unit" | "allergens" | "dietaryDeclarations">,
    name: string,
  ): GuestChoice => ({
    name,
    price: offer.unitPrice,
    unit: unit(offer.unit),
    ...declarations(offer.allergens, offer.dietaryDeclarations),
  });
  const modifiers = (offer: FrozenOffer): GuestModifier[] =>
    offer.offeredModifiers.map((modifier) =>
      modifier.kind === "options"
        ? {
            kind: "options",
            ...(typeof mode === "object" && {
              listId: modifier.id,
              labelIds: modifier.labels.map((l) => l.id),
              defaultLabelId: modifier.defaultLabelId,
            }),
            name: text(modifier.customerName, modifier.name),
            labels: modifier.labels.map((label) => text(label.customerName, label.name)),
          }
        : {
            kind: "extras",
            ...(typeof mode === "object" && {
              listId: modifier.id,
              minPicks: modifier.minPicks,
              maxPicks: modifier.maxPicks,
            }),
            name: text(modifier.customerName, modifier.name),
            items: modifier.items.map((extra) => {
              const p = extra.presentation;
              const parent = text(p.customerName, p.name);
              const { id, measure, hardwareUnit, name, staffName } = extra.unit;
              const serving = id !== eachUnitId && measure === false && hardwareUnit === null;
              return {
                name:
                  p.variantName === null
                    ? parent
                    : `${parent} (${text(p.variantCustomerName, p.variantName)})`,
                ...(typeof mode === "object" && {
                  productId: extra.productId,
                  maxQuantity: extra.maxQuantity,
                }),
                price: extra.price,
                portion: extra.portion,
                preselected: extra.preselected,
                unit: unit(extra.unit),
                ...(serving ? { servingUnit: text(name, staffName) } : {}),
                ...declarations(extra.addAllergens, extra.suitableFor),
              };
            }),
          },
    );
  const setMenu = (set: PublishedSetMenu, setMenuId: string): GuestMember => {
    const choices = set.root.members.flatMap(
      (member): { course: string; choice: GuestChoice }[] => {
        if (member.kind !== "product") return [];
        const offer = set.offers[member.menuItemId]!;
        if (offer.ordering === "staff_only") return [];
        const name = text(offer.customerName, offer.name);
        const pick = (course: string, value: GuestChoice, variantId: string | null) => ({
          course,
          choice: {
            ...value,
            ...(typeof mode === "object" && {
              menuItemId: member.menuItemId,
              productId: member.productId,
              variantId,
              modifiers: modifiers(offer),
              countsAsCourseId: course,
            }),
          },
        });
        return offer.variants.length
          ? offer.variants.map((variant) =>
              pick(
                variant.countsAsCourseId,
                choice(variant, `${name} (${text(variant.customerName, variant.name)})`),
                variant.id,
              ),
            )
          : [pick(offer.countsAsCourseId!, choice(offer, name), null)];
      },
    );
    return {
      kind: "set_menu",
      ...(typeof mode === "object" && { setMenuId }),
      name: text(set.terms.names, set.name),
      price: set.terms.price,
      lines: set.terms.lines.map(({ count, courseIds }) => ({
        count,
        ...(typeof mode === "object" && { courseIds }),
        courses: courseIds.map((id) => text(set.courses[id]!.names, set.courses[id]!.name)),
        choices: choices
          .filter(({ course }) => courseIds.includes(course))
          .map((item) => item.choice),
      })),
    };
  };
  const languages = [...config.languages];
  if ("set" in document) {
    const member = setMenu(document.set, document.setId);
    return {
      name: member.name,
      language,
      languages,
      members: [{ kind: "section", name: "", printSectionId: document.setId, members: [member] }],
    };
  }
  const walk = (members: DocumentMember[], root = false): GuestMember[] =>
    members.flatMap((member): GuestMember[] => {
      if (member.kind === "section") {
        const children = walk(member.members);
        const selectable = mode === "print" && root;
        if ((member.direct && !selectable) || children.length === 0) return children;
        return [
          {
            kind: "section",
            name: text(
              member.names,
              member.direct
                ? (member.includedMenu?.name ?? member.internalName)
                : member.internalName,
            ),
            members: children,
            ...(selectable && { printSectionId: member.sectionId }),
          },
        ];
      }
      if (member.kind === "set_menu") {
        const set = document.setMenus?.[member.menuId];
        return set === undefined ? [] : [setMenu(set, member.menuId)];
      }
      const offer = document.offers[member.menuItemId]!;
      if (offer.ordering !== undefined && offer.ordering !== "public") return [];
      return [
        {
          kind: "product",
          ...((mode === "shareable" || typeof mode === "object") && {
            dishId: member.productId.toLowerCase(),
          }),
          ...(typeof mode === "object" && {
            menuItemId: member.menuItemId,
            productId: member.productId,
            counted: takesExtras(offer.unit),
            ...measurement(offer.unit),
          }),
          name: text(offer.customerName, offer.name),
          description: text(offer.description, null),
          image: offer.image,
          price: menuPriceRange(offer),
          unit: unit(offer.unit),
          ...declarations(offer.allergens, offer.dietaryDeclarations),
          variants: offer.variants.map((v) => ({
            ...choice(v, text(v.customerName, v.name)),
            ...(typeof mode === "object" && { variantId: v.id, ...measurement(v.unit) }),
          })),
          modifiers: modifiers(offer),
        },
      ];
    });
  let members = walk(document.root.members, true);
  if (mode === "print") {
    const loose = members.filter((member) => member.kind !== "section");
    members = members.filter((member) => member.kind === "section");
    if (loose.length) {
      members.unshift({
        kind: "section",
        name: "",
        printSectionId: document.menuId,
        members: loose,
      });
    }
  }
  return {
    ...(typeof mode === "object" && { ordering: mode }),
    name: text(document.menuNames, document.menuName),
    language,
    languages,
    members,
  };
}

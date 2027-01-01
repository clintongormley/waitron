import type { AllergenMap } from "@waitron/db";
import type {
  HardwareUnit,
  ServedSetMenu,
  HomeOrder,
  MenuState,
  NextServicePeriod,
} from "@waitron/shared";

export interface ZoneMenuOffer {
  readonly id: string;
  readonly menuId: string;
  readonly productId: string;
  /** The menu's price, null when the menu sets none or, on a menu other than a set menu, when the
   * product has an Active variant; `unitPrice` is the one charged. */
  readonly grossPrice: string | null;
  /** The price this offer charges. */
  readonly unitPrice: string;
  readonly menuName: string;
  /** Each path of section ids from the menu's root to a list holding the product; `[]` is the top
   * level. */
  readonly placements: readonly (readonly string[])[];
  /** The product's staff-facing name (`products.name`) — plain text, not per-language. */
  readonly name: string;
  /** The product's customer-facing text, locale -> text; `null` or blank falls back to `name`. */
  readonly customerName: Readonly<Record<string, string>> | null;
  readonly kitchenName: string | null;
  /** Who may order the product on its own, as the live version published it. A version published
   * before the setting existed carries none. */
  readonly ordering?: "public" | "staff_only" | "not_sold_separately";
  readonly unit: {
    readonly id: string;
    readonly staffName: string;
    readonly staffAbbreviation: string;
    readonly name: Readonly<Record<string, string>>;
    // The printed short form, frozen onto a sold line as its unit label; the offer carries it so the
    // add-time pricing freeze does not re-read the unit.
    readonly abbreviation: Readonly<Record<string, string>>;
    readonly precision: number;
    readonly hardwareUnit: HardwareUnit | null;
    /** Present only on a unit that measures an amount (ml, g…); a dish sold in one takes no extras. */
    readonly measure?: true;
  };
  readonly category: string | null;
  readonly allergens: Readonly<AllergenMap> | null;
  readonly diet: unknown;
  readonly dietOverride: unknown;
  readonly dietaryDeclarations: readonly string[];
  /** The product's Active variants, each with its RESOLVED `unitPrice`, this menu's stored
   * `menuPrice` override, `available` (Active and Available), and its EFFECTIVE inherited values —
   * its own where set, else its parent's. */
  readonly variants: readonly ZoneMenuOfferVariant[];
  readonly courseId: string | null;
  /** The product is Active and Available now. An unavailable offer is served in its place, marked. */
  readonly available: boolean;
  /** The extras and options lists the published version offers with this dish, in order. */
  readonly offeredModifiers: readonly ZoneOfferedModifier[];
}

/**
 * One list a published offer carries. Every extras item and option label the version holds is
 * present, each marked with whether it can be picked now.
 */
export type ZoneOfferedModifier =
  | {
      readonly kind: "extras";
      readonly id: string;
      readonly name: string;
      readonly customerName: Readonly<Record<string, string>> | null;
      readonly kitchenName: string | null;
      readonly minPicks: number;
      readonly maxPicks: number | null;
      readonly items: readonly {
        readonly productId: string;
        readonly presentation: {
          readonly name: string;
          readonly customerName: Readonly<Record<string, string>> | null;
          readonly kitchenName: string | null;
          readonly variantName: string | null;
          readonly variantCustomerName: Readonly<Record<string, string>> | null;
          readonly variantKitchenName: string | null;
        };
        readonly name: string;
        readonly customerName: Readonly<Record<string, string>> | null;
        readonly kitchenName: string | null;
        /** GROSS, as published. */
        readonly price: string;
        readonly portion: string;
        readonly unit: {
          readonly id: string;
          readonly staffName: string;
          readonly staffAbbreviation: string;
          readonly name: Readonly<Record<string, string>>;
          readonly abbreviation: Readonly<Record<string, string>>;
          readonly precision: number;
          readonly hardwareUnit: HardwareUnit | null;
        };
        readonly maxQuantity: number | null;
        readonly preselected: boolean;
        readonly available: boolean;
        /** As published; null when never reviewed. */
        readonly addAllergens: Readonly<AllergenMap> | null;
      }[];
    }
  | {
      readonly kind: "options";
      readonly id: string;
      readonly name: string;
      readonly customerName: Readonly<Record<string, string>> | null;
      readonly kitchenName: string | null;
      readonly defaultLabelId: string | null;
      readonly labels: readonly {
        readonly id: string;
        readonly name: string;
        readonly customerName: Readonly<Record<string, string>> | null;
        readonly kitchenName: string | null;
        readonly available: boolean;
      }[];
    };

export type ZoneMenuMember =
  | { readonly kind: "set_menu"; readonly menuId: string; readonly name: string }
  | { readonly kind: "product"; readonly menuItemId: string; readonly productId: string }
  | {
      readonly kind: "section";
      readonly sectionId: string;
      /** Its members are drawn in its place; a shortcut to it still opens it. */
      readonly direct?: true;
      readonly internalName: string;
      /** The customer-facing name, locale -> text. */
      readonly names: Readonly<Record<string, string>>;
      readonly image: string | null;
      readonly color: string | null;
      readonly members: readonly ZoneMenuMember[];
    };

/** A published Device Home Page, including the order of its two blocks. */
export interface ZoneDeviceHome {
  readonly shortcuts: readonly (
    | { readonly kind: "product"; readonly productId: string }
    | { readonly kind: "section"; readonly sectionId: string }
    | { readonly kind: "empty" }
  )[];
  readonly order: HomeOrder;
}

/**
 * A menu a zone sells from: its live version, whether it is the zone's default, and that version's
 * structure and Device Home Page.
 */
export interface ZoneMenu {
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly orderable: boolean;
  /** The period that ended earlier this business day whose menu this is, while no running
   * period offers it; else null, and null on a read that resolves no service period
   * (`withDefault: false`). */
  readonly endedPeriodName: string | null;
  readonly pricingMenuId?: string;
  readonly audience: "customer" | "staff";
  readonly versionId: string;
  readonly structure: { readonly members: readonly ZoneMenuMember[] };
  readonly home: ZoneDeviceHome;
}

/** What a zone sells: its active, published menus' live versions, each offer marked with its
 *  availability. */
export interface ZoneOffers {
  readonly service: ZoneMenuState["service"];
  readonly defaultMenuId: string | null;
  readonly menus: readonly ZoneMenu[];
  readonly offers: readonly ZoneMenuOffer[];
  readonly setMenus: readonly ServedSetMenu[];
  /** Digest of current course, reporting category, deleted modifier lists and
   *  published set-menu dish availability.
   *  A read limited by `menuItemIds`
   *  digests only those offers' rows and is not comparable with `ZoneMenuState.liveFields`. */
  readonly liveFields: string;
}

/** A zone's set-menu copies as {@link ZoneOffers} answers them, and the live versions of the
 *  zone's menus on sale at the read's time (none when the zone's menus hold no set menu). */
export interface ZoneSetMenus {
  readonly setMenus: readonly ServedSetMenu[];
  readonly sellingVersionIds: readonly string[];
}

/** A zone's live menus and those its timetable lets it sell at one instant, as a caller that
 *  priced at that instant resolved them. */
export interface ZoneSelling {
  readonly menuIds: readonly string[];
  readonly orderableMenuIds: readonly string[];
}

/** What a zone's live menus hold that cannot be sold now. */
export interface ZoneUnavailable {
  /** Every product or variant that is Inactive or Unavailable, extras items' products included. */
  readonly products: readonly string[];
  /** Unavailable or deleted labels in lists that still exist. */
  readonly optionLabels: readonly string[];
}

/** A zone's live menu versions, and what they hold that cannot be sold now. */
export interface ZoneMenuState {
  readonly defaultMenuId: string | null;
  readonly service: {
    readonly closedOrder?: MenuState["service"]["closedOrder"];
    readonly open: boolean;
    readonly zoneOpen: boolean;
    readonly periodName: string | null;
    readonly periodOccurrenceKey: string | null;
    readonly nextPeriod: NextServicePeriod | null;
    readonly closedZoneName: string | null;
    readonly keepOpen: {
      readonly periodId: string;
      readonly periodName: string;
      readonly endsAt: string;
      readonly running: boolean;
    } | null;
  };
  readonly menus: readonly {
    readonly menuId: string;
    readonly versionId: string;
    readonly orderable: boolean;
    /** The period that ended earlier this business day whose menu this is, while no running
     * period offers it; else null. */
    readonly endedPeriodName: string | null;
    readonly pricingMenuId?: string;
  }[];
  readonly unavailable: ZoneUnavailable;
  /** Digest of current course, reporting category, deleted modifier lists and
   *  published set-menu dish availability. */
  readonly liveFields: string;
  /** Digest of today's runs of the zone's department and their last orders, and, while there are
   *  any, the Routes, the category tree, and the stations' names, whether they are active or the
   *  default, and today's closures. */
  readonly lastOrdersRevision: string;
}

export interface ZoneMenuOfferVariant {
  readonly id: string;
  readonly name: string;
  readonly customerName: Readonly<Record<string, string>> | null;
  readonly kitchenName: string | null;
  readonly image: string | null;
  readonly unitPrice: string;
  readonly menuPrice: string | null;
  readonly available: boolean;
  readonly unit: ZoneMenuOffer["unit"];
  readonly pricingUnit: string;
  readonly category: string | null;
  readonly courseId: string | null;
  readonly allergens: ZoneMenuOffer["allergens"];
  readonly diet: unknown;
  readonly dietOverride: unknown;
  readonly dietaryDeclarations: readonly string[];
}

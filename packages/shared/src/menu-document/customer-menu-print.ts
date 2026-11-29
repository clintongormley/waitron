import { CUSTOMER_MENU_PHOTO_SIZES, type CustomerMenuOnlineSettings } from "./guest-menu.js";

export const CUSTOMER_MENU_PRINT_CHOICES = {
  paper: ["a4", "a3", "a5"],
  orientation: ["portrait", "landscape"],
  photos: CUSTOMER_MENU_PHOTO_SIZES,
  allergens: ["icons", "words"],
  pageColor: ["style", "white"],
} as const;

type PrintChoices = typeof CUSTOMER_MENU_PRINT_CHOICES;
export type CustomerMenuPrintPreferences = {
  [K in keyof PrintChoices]: PrintChoices[K][number];
} & { layout: "one-column"; sections: [] };

export const DEFAULT_CUSTOMER_MENU_PRINT: CustomerMenuPrintPreferences = {
  paper: "a4",
  orientation: "portrait",
  photos: "none",
  allergens: "icons",
  pageColor: "style",
  layout: "one-column",
  sections: [],
};

export interface CustomerMenuSettings {
  styleId: string | null;
  online: Omit<CustomerMenuOnlineSettings, "styleId">;
  print: CustomerMenuPrintPreferences;
}

function isChoice<T>(value: unknown, choices: readonly T[]): value is T {
  return (choices as readonly unknown[]).includes(value);
}

export function checkedCustomerMenuPrint(value: unknown): CustomerMenuPrintPreferences | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const { paper, orientation, photos, allergens, pageColor, layout, sections } = value as Record<
    string,
    unknown
  >;
  const options = CUSTOMER_MENU_PRINT_CHOICES;
  if (
    !isChoice(paper, options.paper) ||
    !isChoice(orientation, options.orientation) ||
    !isChoice(photos, options.photos) ||
    !isChoice(allergens, options.allergens) ||
    !isChoice(pageColor, options.pageColor) ||
    layout !== "one-column" ||
    !Array.isArray(sections) ||
    sections.length !== 0
  )
    return null;
  return { paper, orientation, photos, allergens, pageColor, layout, sections: [] };
}

import { isUuid } from "../ids.js";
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
} & {
  layout: "one-column";
  sections: string[];
  excludedSections?: string[];
  pageBreakSections?: string[];
};

export interface PrintSection {
  id: string;
  name: string;
}

export function printSectionsFor(
  available: readonly PrintSection[],
  print: CustomerMenuPrintPreferences,
  menuId?: string,
) {
  const byId = new Map(available.map((section) => [section.id, section]));
  const excluded = new Set(print.excludedSections);
  const breaks = new Set(print.pageBreakSections);
  const outsideFirst = menuId && !print.sections.includes(menuId) ? [menuId] : [];
  const ordered = new Set([...outsideFirst, ...print.sections, ...byId.keys()]);
  return [...ordered].flatMap((id) => {
    const section = byId.get(id);
    return section ? [{ ...section, included: !excluded.has(id), newPage: breaks.has(id) }] : [];
  });
}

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

function isSectionList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((id) => typeof id === "string" && isUuid(id)) &&
    new Set(value).size === value.length
  );
}

export function checkedCustomerMenuPrint(value: unknown): CustomerMenuPrintPreferences | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const {
    paper,
    orientation,
    photos,
    allergens,
    pageColor,
    layout,
    sections,
    excludedSections,
    pageBreakSections,
  } = value as Record<string, unknown>;
  const options = CUSTOMER_MENU_PRINT_CHOICES;
  if (
    !isChoice(paper, options.paper) ||
    !isChoice(orientation, options.orientation) ||
    !isChoice(photos, options.photos) ||
    !isChoice(allergens, options.allergens) ||
    !isChoice(pageColor, options.pageColor) ||
    layout !== "one-column" ||
    !isSectionList(sections) ||
    (excludedSections !== undefined &&
      (!isSectionList(excludedSections) ||
        excludedSections.some((id) => !sections.includes(id)))) ||
    (pageBreakSections !== undefined &&
      (!isSectionList(pageBreakSections) || pageBreakSections.some((id) => !sections.includes(id))))
  )
    return null;
  return {
    paper,
    orientation,
    photos,
    allergens,
    pageColor,
    layout,
    sections,
    ...(excludedSections !== undefined && { excludedSections }),
    ...(pageBreakSections !== undefined && { pageBreakSections }),
  };
}

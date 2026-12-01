import { expect, it } from "vitest";
import {
  catalogues as setupCatalogues,
  commonEn as setupCommonEnglish,
  en as setupEnglish,
  es as setupSpanish,
} from "../apps/setup/src/i18n/strings.js";
import { shellEn as setupShellEnglish } from "../apps/setup/src/i18n/strings/shell.js";
import { startEn as setupStartEnglish } from "../apps/setup/src/i18n/strings/start.js";
import { venueEn as setupVenueEnglish } from "../apps/setup/src/i18n/strings/venue.js";
import { en as tillEnglish, es as tillSpanish } from "../apps/till/src/i18n/strings.js";

type Strings = Readonly<Record<string, string>>;

const topics: { name: string; english: Strings; base: Strings; overrides?: Strings }[] = [
  { name: "Spanish setup", english: setupEnglish, base: setupSpanish },
  {
    name: "Catalan and Valencian setup shell, start and venue",
    english: {
      ...setupCommonEnglish,
      ...setupShellEnglish,
      ...setupStartEnglish,
      ...setupVenueEnglish,
    },
    base: setupCatalogues["ca-ES"],
    overrides: setupCatalogues["ca-ES-valencia"],
  },
  {
    name: "Spanish till order counts",
    english: orderCounts(tillEnglish),
    base: orderCounts(tillSpanish),
  },
];

function orderCounts(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("order_counts.")),
  );
}

function placeholders(text: string): string[] {
  return (text.match(/\{\w+\}/g) ?? []).toSorted();
}

function links(text: string): string[] {
  // Bare schemes and angle-bracket stand-ins describe what to type, without naming a target.
  return (text.match(/https?:\/\/[\w-][^\s<>"')]*/g) ?? [])
    .map((url) => url.replace(/[.,!?]+$/, ""))
    .toSorted();
}

function inlineTags(text: string): string[] {
  return text.match(/<\/?[a-z][\w-]*(?:\s+[\w:-]+=(?:"[^"]*"|'[^']*'))*\s*\/?>/gi) ?? [];
}

function checkWords(english: Strings, localized: Strings): void {
  for (const [key, text] of Object.entries(localized)) {
    expect(Object.hasOwn(english, key), `${key} is missing from English`).toBe(true);
    const source = english[key];
    expect(text.trim(), `${key} is blank`).not.toBe("");
    expect(placeholders(text), `${key} placeholders`).toEqual(placeholders(source));
    expect(inlineTags(text), `${key} markup`).toEqual(inlineTags(source));
    expect(links(text), `${key} links`).toEqual(links(source));
  }
}

it.each(topics)(
  "covers the $name topic with complete, usable text",
  ({ english, base, overrides }) => {
    // Complete topics include both keys in each singular/plural pair.
    expect(Object.keys(base).toSorted(), "catalogue keys").toEqual(Object.keys(english).toSorted());
    checkWords(english, base);
    if (overrides) checkWords(english, overrides);
  },
);

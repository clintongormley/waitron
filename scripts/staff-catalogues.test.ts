import { expect, it } from "vitest";
import {
  catalogues as setupCatalogues,
  en as setupEnglish,
  es as setupSpanish,
} from "../apps/setup/src/i18n/strings.js";
import {
  initialOwnerStrings,
  initialOwnerValencia,
  initialOwnerWords,
} from "../apps/setup/src/screens/initial-owner-strings.js";
import { en as tillEnglish, es as tillSpanish } from "../apps/till/src/i18n/strings.js";
import {
  PACK_WORDS,
  PART_WORDS,
  type PackLocale,
} from "../packages/recovery-pack/src/i18n/pack-words.js";

type Strings = Readonly<Record<string, string>>;

const topics: { name: string; english: Strings; base: Strings; overrides?: Strings }[] = [
  { name: "Spanish setup", english: setupEnglish, base: setupSpanish },
  {
    name: "Catalan and Valencian setup",
    english: setupEnglish,
    base: setupCatalogues["ca-ES"],
    overrides: setupCatalogues["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian first-owner setup",
    english: initialOwnerStrings.en,
    base: initialOwnerWords("ca-ES"),
    overrides: initialOwnerValencia,
  },
  {
    name: "Catalan recovery pack",
    english: packText("en"),
    base: packText("ca-ES"),
  },
  {
    name: "Valencian recovery pack",
    english: packText("en"),
    base: packText("ca-ES-valencia"),
  },
  {
    name: "Spanish till order counts",
    english: orderCounts(tillEnglish),
    base: orderCounts(tillSpanish),
  },
];

function packText(locale: PackLocale): Strings {
  const pack = PACK_WORDS[locale];
  const parts = PART_WORDS[locale];
  return {
    title: pack.title,
    heading: pack.heading("{venue}"),
    masterKeyLabel: pack.masterKeyLabel("{keyName}"),
    masterKeyQr: pack.masterKeyQr,
    cloudQr: pack.cloudQr("{host}"),
    header: pack.header("{venue}", 9412, "{day}").replace("9412", "{number}"),
    page: pack.page(9412, 9413).replace("9412", "{n}").replace("9413", "{of}"),
    part: pack.part.bucket,
    failedTitle: pack.failedTitle("{part}"),
    bucketTitle: parts.bucket.title,
    bucketIntro: parts.bucket.intro,
    bucketCode: parts.bucket.codeLabel,
    bucketRow: parts.bucket.bucketRow,
    ...Object.fromEntries(parts.bucket.steps.map((step, index) => [`step.${index}`, step])),
    keyRow: parts.keyRow,
    keyChangedOn: parts.keyChangedOn("{day}"),
    generalWhat: parts.general.what,
    generalTodo: parts.general.todo,
    ...Object.fromEntries(
      Object.entries(parts.failures).flatMap(([code, { what, todo }]) => [
        [`${code}.what`, what],
        [`${code}.todo`, todo],
      ]),
    ),
  };
}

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

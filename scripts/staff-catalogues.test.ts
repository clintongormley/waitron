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
import {
  initialSetupCa,
  initialSetupStrings,
  initialSetupValencia,
} from "../apps/setup/src/screens/initial-setup-strings.js";
import { en as tillEnglish, es as tillSpanish } from "../apps/till/src/i18n/strings.js";
import {
  firstHourStrings,
  firstHourValencia,
} from "../packages/fiscal-verifactu/src/setup/first-hour.js";
import {
  seriesPurposes,
  seriesPurposeCa,
  fiscalSetupStrings,
} from "../packages/fiscal-verifactu/src/setup/strings.js";
import {
  controlledWaitValencia,
  emergencyClockValencia,
  emergencyClockWords,
  emergencyWaitValencia,
  promotionWords,
  recoveryHourStrings,
  recoveryHourValencia,
} from "../packages/fiscal-verifactu/src/setup/recovery-hour-words.js";
import { PACK_WORDS } from "../packages/recovery-pack/src/i18n/pack-words.js";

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
    name: "Catalan and Valencian fiscal setup prompts",
    english: initialSetupStrings.en,
    base: initialSetupCa,
    overrides: initialSetupValencia,
  },
  {
    name: "Catalan and Valencian fiscal clock and recovery-pack steps",
    english: firstHourStrings.en,
    base: firstHourStrings["ca-ES"],
    overrides: firstHourValencia,
  },
  {
    name: "Catalan and Valencian fiscal series labels",
    english: Object.fromEntries(seriesPurposes.map((key) => [key, fiscalSetupStrings.en[key]])),
    base: seriesPurposeCa,
  },
  {
    name: "Catalan and Valencian fiscal restore and handover",
    english: clockText(recoveryHourStrings.en),
    base: clockText(recoveryHourStrings["ca-ES"]),
    overrides: clockText(recoveryHourValencia),
  },
  {
    name: "Catalan and Valencian emergency switch clock",
    english: clockText(emergencyClockWords.en),
    base: clockText(emergencyClockWords["ca-ES"]),
    overrides: clockText(emergencyClockValencia),
  },
  {
    name: "Catalan and Valencian planned handover wait",
    english: promotionWords.controlled.en,
    base: promotionWords.controlled["ca-ES"],
    overrides: controlledWaitValencia,
  },
  {
    name: "Catalan and Valencian emergency switch wait",
    english: promotionWords.emergency.en,
    base: promotionWords.emergency["ca-ES"],
    overrides: emergencyWaitValencia,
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

function clockText(
  words: Readonly<Record<string, string | ((first: string, second: string) => string)>>,
): Strings {
  return Object.fromEntries(
    Object.entries(words).map(([key, text]) => [
      key,
      typeof text === "string"
        ? text
        : key === "secondClockOpen"
          ? text("{address}", "")
          : text("{city}", "{abbreviation}"),
    ]),
  );
}

function packText(locale: keyof typeof PACK_WORDS): Strings {
  const { title, heading, masterKeyLabel, masterKeyQr, cloudQr } = PACK_WORDS[locale];
  return {
    title,
    heading: heading("{venue}"),
    masterKeyLabel: masterKeyLabel("{keyName}"),
    masterKeyQr,
    cloudQr: cloudQr("{host}"),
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

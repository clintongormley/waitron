import { expect, it } from "vitest";
import { en as setupEnglish, es as setupSpanish } from "../apps/setup/src/i18n/strings.js";
import { en as tillEnglish, es as tillSpanish } from "../apps/till/src/i18n/strings.js";

type Strings = Readonly<Record<string, string>>;

const topics: { name: string; english: Strings; base: Strings; overrides?: Strings }[] = [
  { name: "Spanish setup", english: setupEnglish, base: setupSpanish },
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
  return (text.match(/https?:\/\/[\w-][^\s<>"')]*|\/help\/[\w/#-]+/g) ?? [])
    .map((url) => url.replace(/[.,!?]+$/, ""))
    .toSorted();
}

function markup(text: string, key: string): string[] {
  const open: string[] = [];
  const tags: string[] = [];
  for (const [tag, close, name] of text.matchAll(
    /<(\/?)(a|b|br|code|em|hr|i|img|kbd|li|ol|p|small|span|strong|ul)\b[^>]*>/gi,
  )) {
    const normal = name.toLowerCase();
    if (close) {
      expect(open.pop(), `${key} closes ${tag} out of order`).toBe(normal);
    } else if (!["br", "hr", "img"].includes(normal)) {
      open.push(normal);
    }
    tags.push(`${close}${normal}`);
  }
  expect(open, `${key} leaves tags open`).toEqual([]);
  return tags.toSorted();
}

function checkWords(english: Strings, localized: Strings): void {
  for (const [key, text] of Object.entries(localized)) {
    expect(Object.hasOwn(english, key), `${key} is missing from English`).toBe(true);
    const source = english[key];
    expect(text.trim(), `${key} is blank`).not.toBe("");
    expect(placeholders(text), `${key} placeholders`).toEqual(placeholders(source));
    expect(markup(text, key), `${key} markup`).toEqual(markup(source, key));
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

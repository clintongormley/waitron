import { expect, it } from "vitest";
import { matchLanguage, matchLocale } from "./language-match.js";

it.each([
  [["ca"], ["es", "ca-ES-valencia"], "ca-ES-valencia"],
  [["ca", "es"], ["es", "ca-ES-valencia"], "ca-ES-valencia"],
  [["en"], ["es", "en-US"], "en-US"],
  [["en-US"], ["en", "en-US"], "en-US"],
  [["en-GB", "es"], ["es", "en-US"], "en-US"],
  [["en-GB"], ["es", "en-US", "en"], "en"],
  [["ca-Latn-ES-valencia"], ["es", "ca-Latn-ES"], "ca-Latn-ES"],
  [["ca-ES-valencia"], ["es", "ca"], "ca"],
  [["ca-valencia"], ["es", "ca-ES-valencia", "ca"], "ca"],
  [["fr"], ["es", "en"], undefined],
  [["", "invalid_tag", "*", "EN-us-u-nu-latn"], ["es", "en-US"], "en-US"],
  [["de", "en"], ["en", "de"], "de"],
  [["en-AU"], ["en-GB", "en-US"], "en-GB"],
  [[], ["es", "en"], undefined],
  [["en"], [], undefined],
])("matches %j against %j as %s", (preferences, offered, expected) => {
  expect(matchLanguage(preferences, offered)).toBe(expected);
});

const locales = ["en-GB", "es-ES", "ca-ES-valencia", "ca-ES", "gl-ES", "eu-ES"] as const;

const weightedCases: [readonly [string, number][], string][] = [
  [
    [
      ["CA-valencia", 1],
      ["ca", 1],
    ],
    "ca-ES-valencia",
  ],
  [
    [
      ["ca", 1],
      ["ca-ES-valencia", 1],
    ],
    "ca-ES",
  ],
  [
    [
      ["ca", 0],
      ["ca-valencia", 1],
    ],
    "ca-ES-valencia",
  ],
  [
    [
      ["en", 0],
      ["en-US", 1],
      ["es", 0.5],
    ],
    "es-ES",
  ],
  [
    [
      ["ca-ES-valencia", 0],
      ["ca", 1],
      ["*", 0.5],
    ],
    "ca-ES",
  ],
  [
    [
      ["en-!", 1],
      ["gl", 0.5],
    ],
    "gl-ES",
  ],
  [
    [
      ["es", 0.5],
      ["eu", 0.5],
    ],
    "es-ES",
  ],
  [
    [
      ["en-GB", 0],
      ["*", 0.5],
    ],
    "es-ES",
  ],
  [
    [
      ["fr", 1],
      ["es", 0],
    ],
    "en-GB",
  ],
];

it("applies the wildcard only to languages without an explicit preference", () => {
  expect(
    matchLocale(
      [
        { range: "*", weight: 1, index: 0 },
        { range: "en", weight: 0.5, index: 1 },
      ],
      locales,
      "en-GB",
    ),
  ).toBe("es-ES");
});

it.each(weightedCases)("matches weighted ranges %j as %s", (preferences, expected) => {
  expect(
    matchLocale(
      preferences.map(([range, weight], index) => ({ range, weight, index })),
      locales,
      "en-GB",
    ),
  ).toBe(expected);
});

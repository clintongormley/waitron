import { describe, expect, test } from "vitest";
import { contrastRatio } from "./colour.js";
import { MODES, type Mode } from "./defaults.js";
import {
  canFixAll,
  deriveThemeFrom,
  fixAll,
  normaliseChoices,
  WAITRON_CHOICES,
  type DerivedTheme,
  type ThemeChoices,
} from "./theme.js";
import { BRAND_FAMILY, colourToken, THEME_COLOURS, THEME_RADII, THEME_TOKENS } from "./tokens.js";
import { deriveTheme, WAITRON_DEFAULTS } from "./waitron.js";

const P = colourToken;
const ratio = (a: string, b: string) => contrastRatio(a, b).toFixed(2);

const DARK_GREEN: ThemeChoices = {
  ...WAITRON_CHOICES,
  brandColor: "#1e5b3a",
  background: "tinted",
  corners: "round",
};
const LEMON: ThemeChoices = { ...WAITRON_CHOICES, brandColor: "#f2d300" };

const waitronValue = (mode: Mode, token: string) =>
  (WAITRON_DEFAULTS[mode][token] ?? WAITRON_DEFAULTS.structure[token])!;

const differing = (theme: DerivedTheme, mode: Mode) =>
  THEME_TOKENS.filter((token) => theme[mode][token] !== waitronValue(mode, token));

function expectFullList(theme: DerivedTheme) {
  for (const mode of MODES) expect(Object.keys(theme[mode])).toEqual(THEME_TOKENS);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

describe("Waitron's look", () => {
  test("Waitron's choices are its own brand colour, Neutral, standard corners and nothing by hand", () => {
    expect(WAITRON_CHOICES).toEqual({
      brandColor: null,
      brandFix: {},
      background: "neutral",
      corners: "standard",
      handSet: { light: {}, dark: {} },
      logo: null,
      textScale: 100,
      text: {},
    });
  });

  test("normalising keeps the logo as sent", () => {
    const L = "a".repeat(64) + ".webp";
    expect(
      normaliseChoices({ ...WAITRON_CHOICES, brandColor: "#F2D300", logo: { light: L } }).logo,
    ).toEqual({ light: L });
  });

  test("every token is Waitron's own value, with no tint", () => {
    const theme = deriveTheme(WAITRON_CHOICES);
    for (const mode of MODES) {
      for (const colour of THEME_COLOURS) {
        expect(theme[mode][P(colour)], `${mode} ${colour}`).toBe(WAITRON_DEFAULTS[mode][P(colour)]);
      }
      for (const radius of THEME_RADII) {
        expect(theme[mode][radius]).toBe(WAITRON_DEFAULTS.structure[radius]);
      }
    }
    expect(theme.tintStrength).toBeNull();
    expect(theme.warnings).toEqual([]);
    expectFullList(theme);
  });

  test("Tinted moves seven light and nine dark colours, none of them in the brand family", () => {
    const theme = deriveTheme({ ...WAITRON_CHOICES, background: "tinted" });
    expect(differing(theme, "light")).toHaveLength(7);
    expect(differing(theme, "dark")).toHaveLength(9);
    for (const mode of MODES) {
      for (const colour of BRAND_FAMILY) {
        expect(theme[mode][P(colour)], `${mode} ${colour}`).toBe(WAITRON_DEFAULTS[mode][P(colour)]);
      }
    }
    expect(theme.tintStrength).toEqual({ light: 1, dark: 1 });
    expectFullList(theme);
  });

  test("normalising Waitron's brand colour drops a brand fix flag", () => {
    expect(normaliseChoices({ ...WAITRON_CHOICES, brandFix: { light: true } }).brandFix).toEqual(
      {},
    );
  });

  test("a brand fix flag with Waitron's brand colour gives exactly Waitron's values", () => {
    const theme = deriveTheme({ ...WAITRON_CHOICES, brandFix: { light: true, dark: true } });
    expect(theme).toEqual(deriveTheme(WAITRON_CHOICES));
    expect(differing(theme, "light")).toEqual([]);
    expect(differing(theme, "dark")).toEqual([]);
  });
});

describe("the dark-green brand (#1e5b3a), Tinted, Round", () => {
  test.each(MODES)("tints the %s underline only for Tinted backgrounds", (mode) => {
    const neutral = deriveTheme({ ...DARK_GREEN, background: "neutral" });
    const tinted = deriveTheme(DARK_GREEN);
    expect(neutral[mode][P("field-underline")]).toBe(mode === "light" ? "#7c9097" : "#647c84");
    expect(tinted[mode][P("field-underline")]).not.toBe(neutral[mode][P("field-underline")]);
    expect(tinted[mode][P("field-line")]).toBe(neutral[mode][P("field-line")]);
    expect(
      contrastRatio(tinted[mode][P("field-underline")]!, tinted[mode][P("field-fill")]!),
    ).toBeGreaterThanOrEqual(3);
  });

  test("paints the brand colour as picked in both modes", () => {
    const theme = deriveTheme(DARK_GREEN);
    expect(theme.light[P("primary")]).toBe("#1e5b3a");
    expect(theme.light[P("on-primary")]).toBe("#ffffff");
    expect(ratio("#ffffff", theme.light[P("primary")]!)).toBe("8.04");
    expect(theme.light[P("bg")]).toBe("#f0f9f3");
    expect(theme.dark[P("primary")]).toBe("#1e5b3a");
    expect(theme.dark[P("bg")]).toBe("#0b110d");
    expect(theme.dark[P("surface")]).toBe("#141b17");
    expect(theme.dark[P("field-fill")]).toBe("#25332a");
    for (const mode of MODES) {
      expect(THEME_RADII.map((radius) => theme[mode][radius])).toEqual(["8px", "14px", "24px"]);
    }
    expectFullList(theme);
  });

  test("the dark brand fix paints the fix's shade in dark and leaves light alone", () => {
    const theme = deriveTheme({ ...DARK_GREEN, brandFix: { dark: true } });
    expect(theme.dark[P("primary")]).toBe("#4a8562");
    expect(theme.dark[P("on-primary")]).toBe("#000000");
    expect(ratio("#000000", theme.dark[P("primary")]!)).toBe("4.82");
    expect(theme.dark[P("bg")]).toBe("#0b110d");
    expect(theme.light).toEqual(deriveTheme(DARK_GREEN).light);
    expectFullList(theme);
  });

  test("every light and dark token equals the reference's", () => {
    const theme = deriveTheme(DARK_GREEN);
    expect(theme.tintStrength).toEqual({ light: 1, dark: 1 });
    expect(theme.light).toEqual({
      [P("bg")]: "#f0f9f3",
      [P("surface")]: "#ffffff",
      [P("surface-raised")]: "#ffffff",
      [P("surface-lifted")]: "#d8f1e0",
      [P("surface-sunken")]: "#d2dcd5",
      [P("track")]: "#c5cfc8",
      [P("border")]: "#d2dcd5",
      [P("text")]: "#231f20",
      [P("text-muted")]: "#626366",
      [P("primary")]: "#1e5b3a",
      [P("primary-hover")]: "#074a2a",
      [P("on-primary")]: "#ffffff",
      [P("primary-disabled")]: "#91cea7",
      [P("on-primary-disabled")]: "#ffffff",
      [P("primary-text")]: "#1e5b3a",
      [P("focus")]: "#1e5b3a",
      [P("field-fill")]: "#eef6f1",
      [P("field-underline")]: "#7b8b80",
      [P("field-line")]: "#7d8390",
      [P("field-label-focus")]: "#1e5b3a",
      [P("field-value")]: "#231f20",
      [P("field-fill-disabled")]: "#f4f8f5",
      [P("stepper-button")]: "#def8e7",
      "--wt-radius-sm": "8px",
      "--wt-radius-md": "14px",
      "--wt-radius-lg": "24px",
      "--wt-font-size-sm": "0.75rem",
      "--wt-font-size-md": "0.875rem",
      "--wt-font-size-lg": "1.125rem",
      "--wt-font-size-xl": "1.375rem",
      "--wt-font-family": 'system-ui, -apple-system, "Segoe UI", sans-serif',
      "--wt-font-weight-normal": "400",
      "--wt-font-weight-medium": "500",
      "--wt-font-weight-bold": "600",
    });
    expect(theme.dark).toEqual({
      [P("bg")]: "#0b110d",
      [P("surface")]: "#141b17",
      [P("surface-raised")]: "#1d2520",
      [P("surface-lifted")]: "#263e2f",
      [P("surface-sunken")]: "#0b110d",
      [P("track")]: "#2f3832",
      [P("border")]: "#2f3832",
      [P("text")]: "#eceef2",
      [P("text-muted")]: "#a1a7b3",
      [P("primary")]: "#1e5b3a",
      [P("primary-hover")]: "#074a2a",
      [P("on-primary")]: "#ffffff",
      [P("primary-disabled")]: "#1f3628",
      [P("on-primary-disabled")]: "#96ab9d",
      [P("primary-text")]: "#73af89",
      [P("focus")]: "#73af89",
      [P("field-fill")]: "#25332a",
      [P("field-underline")]: "#6f8376",
      [P("field-line")]: "#7a8291",
      [P("field-label-focus")]: "#73af89",
      [P("field-value")]: "#eceef2",
      [P("field-fill-disabled")]: "#1a201c",
      [P("stepper-button")]: "#182c1f",
      "--wt-radius-sm": "8px",
      "--wt-radius-md": "14px",
      "--wt-radius-lg": "24px",
      "--wt-font-size-sm": "0.75rem",
      "--wt-font-size-md": "0.875rem",
      "--wt-font-size-lg": "1.125rem",
      "--wt-font-size-xl": "1.375rem",
      "--wt-font-family": 'system-ui, -apple-system, "Segoe UI", sans-serif',
      "--wt-font-weight-normal": "400",
      "--wt-font-weight-medium": "500",
      "--wt-font-weight-bold": "600",
    });
  });

  test("a text size moves the four sizes and nothing else", () => {
    const standard = deriveTheme(DARK_GREEN);
    const larger = deriveTheme({ ...DARK_GREEN, textScale: 130 });
    const sizes = {
      "--wt-font-size-sm": "1rem",
      "--wt-font-size-md": "1.125rem",
      "--wt-font-size-lg": "1.4375rem",
      "--wt-font-size-xl": "1.8125rem",
    };
    for (const mode of MODES) {
      expect(larger[mode]).toEqual({ ...standard[mode], ...sizes });
      expect(THEME_TOKENS.filter((token) => larger[mode][token] !== standard[mode][token])).toEqual(
        Object.keys(sizes),
      );
    }
    expect(larger.warnings).toEqual(standard.warnings);
    expect(larger.tintStrength).toEqual(standard.tintStrength);
  });

  test("a remembered settle does not carry another text size", () => {
    expect(deriveTheme({ ...LEMON, textScale: 130 }).light["--wt-font-size-md"]).toBe("1.125rem");
    const again = deriveTheme(LEMON);
    expect(again.light["--wt-font-size-md"]).toBe("0.875rem");
    expect(again.dark["--wt-font-size-md"]).toBe("0.875rem");
  });

  test("a text set by hand moves only its own tokens", () => {
    const plain = deriveTheme({ ...DARK_GREEN, textScale: 130 });
    const hand = deriveTheme({
      ...DARK_GREEN,
      textScale: 130,
      text: { family: "serif", size: { sm: 9 }, weight: { bold: 800 } },
    });
    for (const mode of MODES) {
      expect(plain[mode]["--wt-font-size-sm"]).toBe("1rem");
      expect(hand[mode]).toEqual({
        ...plain[mode],
        "--wt-font-size-sm": "0.75rem",
        "--wt-font-family": 'ui-serif, Georgia, "Times New Roman", serif',
        "--wt-font-weight-bold": "800",
      });
      expect(THEME_TOKENS.filter((token) => hand[mode][token] !== plain[mode][token])).toEqual([
        "--wt-font-size-sm",
        "--wt-font-family",
        "--wt-font-weight-bold",
      ]);
    }
    expect(hand.warnings).toEqual(plain.warnings);
    expect(hand.tintStrength).toEqual(plain.tintStrength);
  });

  test("a remembered settle does not carry another text choice", () => {
    const hand = deriveTheme({
      ...LEMON,
      text: { family: "serif", size: { sm: 9 }, weight: { bold: 800 } },
    });
    expect(hand.light["--wt-font-weight-bold"]).toBe("800");
    const again = deriveTheme(LEMON);
    for (const mode of MODES) {
      expect(again[mode]["--wt-font-family"]).toBe(WAITRON_DEFAULTS.structure["--wt-font-family"]);
      expect(again[mode]["--wt-font-weight-bold"]).toBe("600");
      expect(again[mode]["--wt-font-size-sm"]).toBe("0.75rem");
    }
  });

  test("an uppercase brand colour gives the same theme as the lowercase one", () => {
    expect(deriveTheme({ ...DARK_GREEN, brandColor: "#1E5B3A" })).toEqual(deriveTheme(DARK_GREEN));
  });

  test("a brand colour that is not #rrggbb is refused", () => {
    expect(() => deriveTheme({ ...DARK_GREEN, brandColor: "#1e5" })).toThrow(RangeError);
    expect(() => deriveTheme({ ...DARK_GREEN, brandColor: "1e5b3a" })).toThrow(RangeError);
  });

  test("a deep-frozen choices object derives, and two calls give equal themes", () => {
    const frozen = deepFreeze({ ...DARK_GREEN, brandFix: { dark: true as const } });
    const first = deriveTheme(frozen);
    expect(deriveTheme(frozen)).toEqual(first);
    expect(first.dark[P("primary")]).toBe("#4a8562");
  });
});

describe("the lemon brand (#f2d300), Neutral", () => {
  test("paints as picked, and the light fix paints a darker shade", () => {
    const picked = deriveTheme(LEMON);
    expect(picked.light[P("primary")]).toBe("#f2d300");
    expect(picked.dark[P("primary")]).toBe("#f2d300");
    expect(picked.tintStrength).toBeNull();

    const fixed = deriveTheme({ ...LEMON, brandFix: { light: true } });
    const primary = fixed.light[P("primary")]!;
    expect(primary).toBe("#9d8a15");
    expect(fixed.light[P("on-primary")]).toBe("#000000");
    expect(ratio("#000000", primary)).toBe("6.08");
    expect(ratio(primary, "#ffffff")).toBe("3.45");
    expect(ratio(primary, fixed.light[P("bg")]!)).toBe("3.23");
    expect(fixed.dark[P("primary")]).toBe("#f2d300");
    expectFullList(picked);
    expectFullList(fixed);
  });
});

describe("text warnings", () => {
  const SMALL: ThemeChoices = { ...LEMON, text: { size: { sm: 10, md: 9 } } };

  test("a text warning follows the colour warnings", () => {
    const { warnings } = deriveTheme(SMALL);
    expect(warnings.map((warning) => [warning.field, warning.mode, warning.fix])).toEqual([
      ["brandColor", "light", expect.any(String)],
      ["text.size.sm", null, 12],
      ["text.size.md", null, 12],
    ]);
    expect(warnings[1]).toEqual({
      field: "text.size.sm",
      mode: null,
      against: [],
      fix: 12,
      blockedBy: [],
    });
  });

  test("Fix all takes the text fixes too", () => {
    const fixed = fixAll(WAITRON_DEFAULTS, SMALL);
    expect(fixed.brandFix.light).toBe(true);
    expect(fixed.text.size).toEqual({ sm: 12, md: 12 });
    expect(deriveTheme(fixed).warnings).toEqual([]);
    expect(canFixAll(WAITRON_DEFAULTS, SMALL)).toBe(true);
  });

  test("Fix all leaves a text size that does not warn as it was", () => {
    const fixed = fixAll(WAITRON_DEFAULTS, {
      ...WAITRON_CHOICES,
      text: { size: { sm: 10, lg: 30 } },
    });
    expect(fixed.text.size).toEqual({ sm: 12, lg: 30 });
  });
});

describe("Waitron's teal typed as a custom colour (#007392), Neutral", () => {
  test("works out its own dark link colour rather than Waitron's, and offers #2082a2 for its dark buttons", () => {
    const theme = deriveTheme({ ...WAITRON_CHOICES, brandColor: "#007392" });
    expect(theme.dark[P("primary")]).toBe("#007392");
    expect(theme.dark[P("on-primary")]).toBe("#ffffff");
    expect(theme.dark[P("primary-text")]).toBe("#52accd");
    expect(theme.warnings).toEqual([
      expect.objectContaining({ field: "brandColor", mode: "dark", fix: "#2082a2" }),
    ]);
    expect(theme.dark[P("primary-text")]).not.toBe(WAITRON_DEFAULTS.dark[P("primary-text")]);
    expectFullList(theme);
  });
});

describe("the tint gives way", () => {
  // A contrived palette.
  const contrived = {
    ...WAITRON_DEFAULTS,
    light: { ...WAITRON_DEFAULTS.light, [P("track")]: "#d0d0d0", [P("text")]: "#585858" },
  };

  test("to 0.6 when full strength fails a rule between worked-out colours", () => {
    const theme = deriveThemeFrom(contrived, DARK_GREEN);
    expect(theme.tintStrength?.light).toBe(0.6);
    expect(theme.light[P("track")]).toBe("#cacfcb");
    expect(theme.light[P("bg")]).toBe("#f3f8f5");
    expectFullList(theme);
  });

  test("to nothing when no strength clears the rule, keeping Waitron's own hues", () => {
    const textOnPage = {
      ...WAITRON_DEFAULTS,
      light: { ...WAITRON_DEFAULTS.light, [P("text")]: WAITRON_DEFAULTS.light[P("bg")]! },
    };
    const theme = deriveThemeFrom(textOnPage, DARK_GREEN);
    expect(theme.tintStrength?.light).toBe(0);
    expect(
      ["bg", "surface-sunken", "border", "track", "field-fill", "field-fill-disabled"].map(
        (colour) => theme.light[P(colour)],
      ),
    ).toEqual(["#f7f7f8", "#d6d9e0", "#d6d9e0", "#cdd0d8", "#edf5f8", "#f7f7f8"]);
    expect(theme.light[P("text")]).toBe("#59595a");
  });

  test("not at all on Waitron's real palette", () => {
    expect(deriveThemeFrom(WAITRON_DEFAULTS, DARK_GREEN).tintStrength?.light).toBe(1);
  });
});

test("fits the off-switch field line to a venue's dark dialog colour", () => {
  const theme = deriveTheme({
    ...WAITRON_CHOICES,
    handSet: { light: {}, dark: { "surface-raised": "#3a3f4a" } },
  });
  expect(theme.dark[P("surface-raised")]).toBe("#3a3f4a");
  expect(
    contrastRatio(theme.dark[P("field-line")]!, theme.dark[P("surface-raised")]!),
  ).toBeGreaterThanOrEqual(3);
});

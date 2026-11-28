import {
  isStoredColor,
  MEDIA_FILENAME,
  type CustomerMenuAppearance,
  type CustomerMenuFont,
  type CustomerMenuStyleAppearance,
} from "@waitron/shared";
import {
  contrastRatio,
  deriveThemeFrom,
  fromOklch,
  type Mode,
  toOklch,
  typefaceStack,
  WAITRON_CHOICES,
  type WaitronDefaults,
} from "@waitron/ui-core/theme";
import type { PreparedMenuAppearance } from "./customer-menu-snapshot.js";

function menuColorScheme(pageColor?: string): Mode {
  return pageColor && contrastRatio(pageColor, "#ffffff") > contrastRatio(pageColor, "#000000")
    ? "dark"
    : "light";
}

function tintedSecondaryText(palette: Readonly<Record<string, string>>, tint: string): string {
  const muted = palette["--wt-color-text-muted"]!;
  const { L } = toOklch(muted);
  const { C, H } = toOklch(tint);
  const colored = fromOklch({ L, C: Math.min(C, 0.025), H });
  const grounds = ["--wt-color-bg", "--wt-color-surface", "--wt-color-surface-raised"];
  return grounds.every((token) => contrastRatio(colored, palette[token]!) >= 4.5) ? colored : muted;
}

function menuFontStack(font: CustomerMenuFont, defaults: WaitronDefaults): string {
  return font === "noto-sans"
    ? `"Waitron Menu Noto Sans", ${typefaceStack("system", defaults)}`
    : typefaceStack(font, defaults);
}

function menuAppearanceTokens(
  appearance: CustomerMenuAppearance,
  scheme: Mode,
  defaults: WaitronDefaults,
): Record<string, string> {
  const { pageColor, textColor, headingColor, textFont, headingFont } = appearance;
  const { [scheme]: palette } = deriveThemeFrom(defaults, {
    ...WAITRON_CHOICES,
    brandColor: headingColor ?? null,
    brandFix: { [scheme]: true },
    handSet: {
      ...WAITRON_CHOICES.handSet,
      [scheme]: {
        ...(pageColor && { bg: pageColor, surface: pageColor }),
        ...(textColor && { text: textColor }),
      },
    },
    text: textFont === "serif" ? { family: textFont } : {},
  });
  const tint = textColor ?? pageColor;
  return {
    ...palette,
    "--wt-menu-dish-line": `color-mix(in oklab, var(--wt-color-text) ${scheme === "light" ? 12 : 24}%, var(--wt-color-bg))`,
    ...(tint && { "--wt-color-text-muted": tintedSecondaryText(palette, tint) }),
    "--wt-menu-heading-font": menuFontStack(headingFont ?? "system", defaults),
    ...(textFont === "noto-sans" && {
      "--wt-font-family": menuFontStack(textFont, defaults),
      "--wt-menu-text-font-adjust": "from-font",
    }),
    ...(headingFont === "noto-sans" && {
      "--wt-menu-heading-font-adjust": "from-font",
    }),
    ...(headingFont === "serif" && {
      "--wt-menu-heading-weight": "var(--wt-font-weight-normal)",
    }),
    ...(textFont === "serif" && {
      "--wt-menu-entry-weight": "var(--wt-font-weight-medium)",
    }),
    ...(headingColor && {
      "--wt-menu-heading-color": headingColor,
      "--wt-menu-current-section-text": "var(--wt-color-text)",
    }),
  };
}

export function prepareMenuAppearance(
  defaults: WaitronDefaults,
  appearance?: CustomerMenuStyleAppearance,
): PreparedMenuAppearance | undefined {
  if (appearance == null) return undefined;
  const { pageColor, textColor, headingColor, textFont, headingFont } = appearance;
  const invalidColor = [pageColor, textColor, headingColor].some(
    (color) =>
      color !== undefined && (typeof color !== "string" || !isStoredColor(color.toLowerCase())),
  );
  const invalidFont = [textFont, headingFont].some(
    (font) => font !== undefined && font !== "system" && font !== "serif" && font !== "noto-sans",
  );
  if (invalidColor || invalidFont) return undefined;
  const scheme = menuColorScheme(pageColor);
  return {
    scheme,
    tokens: menuAppearanceTokens(appearance, scheme, defaults),
    ...(appearance.logoImage &&
      MEDIA_FILENAME.test(appearance.logoImage) && {
        logoImage: appearance.logoImage,
      }),
    ...(appearance.uppercaseNames === true && { uppercaseNames: true }),
    ...(appearance.dishLines === true && { dishLines: true }),
  };
}

import {
  CUSTOMER_MENU_FONT_HASH,
  isStoredColor,
  MEDIA_FILENAME,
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
  const grounds = [
    "--wt-color-bg",
    "--wt-color-surface",
    "--wt-color-surface-raised",
    "--wt-color-field-fill",
  ];
  return grounds.every((token) => contrastRatio(colored, palette[token]!) >= 4.5) ? colored : muted;
}

function menuFieldFill(page: string, scheme: Mode) {
  const { L, C, H } = toOklch(page);
  const target = scheme === "light" ? 0.934 : 0.33;
  return fromOklch({
    L:
      Math.abs(L - target) < 0.042
        ? L + (scheme === "light" && L < target ? 0.042 : -0.042)
        : target,
    C: Math.min(C * 1.6, 0.025),
    H,
  });
}

function menuFontStack(font: CustomerMenuFont, defaults: WaitronDefaults): string {
  return font === "noto-sans"
    ? `"Waitron Menu Noto Sans", ${typefaceStack("system", defaults)}`
    : typefaceStack(font, defaults);
}

export function menuFontFamily(hash: string): string {
  return `Waitron-menu-${hash}`;
}

export function menuFontSource(url: string): string {
  return `url(${JSON.stringify(url)}) format("woff2")`;
}

export function staffMenuFontUrl(hash: string): string {
  return `/management-api/media/fonts/${hash}.woff2`;
}

function menuAppearanceTokens(
  appearance: CustomerMenuStyleAppearance,
  scheme: Mode,
  defaults: WaitronDefaults,
): Record<string, string> {
  const {
    pageColor,
    textColor,
    headingColor,
    textFont,
    headingFont,
    headingFontFile,
    textFontFile,
  } = appearance;
  const headingHash =
    headingFontFile && CUSTOMER_MENU_FONT_HASH.test(headingFontFile.hash)
      ? headingFontFile.hash
      : undefined;
  const textHash =
    textFontFile && CUSTOMER_MENU_FONT_HASH.test(textFontFile.hash) ? textFontFile.hash : undefined;
  const uploadedStack = (hash: string | undefined, fallback: CustomerMenuFont) =>
    hash
      ? `${menuFontFamily(hash)}, ${menuFontStack(fallback, defaults)}`
      : menuFontStack(fallback, defaults);
  const { [scheme]: palette } = deriveThemeFrom(defaults, {
    ...WAITRON_CHOICES,
    brandColor: headingColor ?? null,
    brandFix: { [scheme]: true },
    handSet: {
      ...WAITRON_CHOICES.handSet,
      [scheme]: {
        ...(pageColor && {
          bg: pageColor,
          surface: pageColor,
          "field-fill": menuFieldFill(pageColor, scheme),
        }),
        ...(textColor && { text: textColor }),
      },
    },
    text: textFont === "serif" ? { family: textFont } : {},
  });
  const tint = textColor ?? pageColor;
  return {
    ...palette,
    "--wt-color-danger": defaults[scheme]["--wt-color-danger"]!,
    "--wt-menu-dish-line": `color-mix(in oklab, var(--wt-color-text) ${scheme === "light" ? 12 : 24}%, var(--wt-color-bg))`,
    ...(tint && { "--wt-color-text-muted": tintedSecondaryText(palette, tint) }),
    "--wt-menu-heading-font": uploadedStack(headingHash, headingFont ?? "system"),
    ...((textHash || textFont === "noto-sans") && {
      "--wt-font-family": uploadedStack(textHash, textFont ?? "system"),
      "--wt-menu-text-font-adjust": "from-font",
    }),
    ...((headingHash || headingFont === "noto-sans") && {
      "--wt-menu-heading-font-adjust": "from-font",
    }),
    ...(!headingHash &&
      headingFont === "serif" && {
        "--wt-menu-heading-weight": "var(--wt-font-weight-normal)",
      }),
    ...(!textHash &&
      textFont === "serif" && {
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
  const fontHashes = [
    ...new Set(
      [appearance.headingFontFile?.hash, appearance.textFontFile?.hash].filter(
        (hash): hash is string => typeof hash === "string" && CUSTOMER_MENU_FONT_HASH.test(hash),
      ),
    ),
  ];
  const scheme = menuColorScheme(pageColor);
  return {
    scheme,
    ...(fontHashes.length > 0 && { fontHashes }),
    tokens: menuAppearanceTokens(appearance, scheme, defaults),
    ...(appearance.logoImage &&
      MEDIA_FILENAME.test(appearance.logoImage) && {
        logoImage: appearance.logoImage,
      }),
    ...(appearance.uppercaseNames === true && { uppercaseNames: true }),
    ...(appearance.dishLines === true && { dishLines: true }),
  };
}

export function addMenuFont(doc: Document, hash: string, url: string): FontFace {
  const face = new FontFace(menuFontFamily(hash), menuFontSource(url), {
    weight: "400",
    display: "swap",
  });
  doc.fonts.add(face);
  return face;
}

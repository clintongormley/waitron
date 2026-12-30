import { expect, test, afterEach } from "vitest";
import { page } from "vitest/browser";
import { contrastRatio } from "../theme/colour.js";
import { mountTokenRoot, token } from "./token-test-helpers.js";

const rootStyle = document.documentElement.getAttribute("style");
let host: HTMLElement;
let overrideSheet: CSSStyleSheet | undefined;

afterEach(() => {
  host?.remove();
  if (rootStyle === null) document.documentElement.removeAttribute("style");
  else document.documentElement.setAttribute("style", rootStyle);
  // Clean up the override sheet so it cannot leak into other test files.
  if (overrideSheet) {
    const stale = overrideSheet;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== stale);
    overrideSheet = undefined;
  }
});

function mount(): HTMLElement {
  host = mountTokenRoot();
  return host;
}

test("defines the structural contract", () => {
  const el = mount();
  for (const name of [
    "--wt-space-1",
    "--wt-space-2",
    "--wt-space-3",
    "--wt-space-4",
    "--wt-space-5",
    "--wt-radius-sm",
    "--wt-radius-md",
    "--wt-radius-lg",
    "--wt-radius-full",
    "--wt-font-family",
    "--wt-font-family-mono",
    "--wt-font-family-google",
    "--wt-font-weight-medium",
    "--wt-google-mark-size",
    "--wt-google-mark-gap",
    "--wt-google-button-line-height",
    "--wt-google-button-font-size",
    "--wt-google-button-font-weight",
    "--wt-font-size-sm",
    "--wt-font-size-md",
    "--wt-font-size-lg",
    "--wt-tap-min",
    "--wt-opacity-disabled",
    "--wt-opacity-hover",
    "--wt-color-veil",
    "--wt-color-veil-solid",
    "--wt-blur-veil",
    "--wt-color-spinner-track",
    "--wt-dialog-max-width",
    "--wt-modal-max-width",
    "--wt-modal-compact-width",
    "--wt-modal-standard-width",
    "--wt-modal-medium-height",
    "--wt-modal-inline-margin",
    "--wt-modal-inline-padding",
    "--wt-keyboard-inset",
    "--wt-keyboard-top",
    "--wt-form-max-width",
    "--wt-field-max-width",
    "--wt-cell-name-max-width",
    "--wt-stepper-field-width",
    "--wt-stepper-button-width",
    "--wt-slider-thumb-size",
    "--wt-help-badge-target",
    "--wt-help-badge-size",
    "--wt-price-field-width",
    "--wt-duration-fade",
    "--wt-duration-page",
    "--wt-duration-move",
    "--wt-duration-disclosure",
    "--wt-duration-pulse-slow",
    "--wt-duration-pulse-fast",
    "--wt-field-height",
    "--wt-field-line-width",
    "--wt-field-line-width-active",
    "--wt-dropdown-row-height",
  ]) {
    expect(token(el, name), `${name} should be defined`).not.toBe("");
  }
});

test("a slow pulse is 2 s and a fast one 1 s, twice as quick", () => {
  const el = mount();
  expect(token(el, "--wt-duration-pulse-slow")).toBe("2000ms");
  expect(token(el, "--wt-duration-pulse-fast")).toBe("1000ms");
});

test("the type scale is 12px small, 14px body, 18px large and 22px extra large", () => {
  const el = mount();
  const probe = document.createElement("span");
  el.appendChild(probe);
  const size = (name: string) => {
    probe.style.fontSize = `var(${name})`;
    return getComputedStyle(probe).fontSize;
  };
  expect(size("--wt-font-size-sm")).toBe("12px");
  expect(size("--wt-font-size-md")).toBe("14px");
  expect(size("--wt-font-size-lg")).toBe("18px");
  expect(size("--wt-font-size-xl")).toBe("22px");
});

test("the four text roles double with the browser's root text size", () => {
  const el = mount();
  document.documentElement.style.fontSize = "32px";
  const probe = document.createElement("span");
  el.append(probe);
  for (const [key, expected] of [
    ["sm", 24],
    ["md", 28],
    ["lg", 36],
    ["xl", 44],
  ] as const) {
    probe.style.fontSize = `var(--wt-font-size-${key})`;
    expect(getComputedStyle(probe).fontSize, key).toBe(`${expected}px`);
  }
});

test("the news is 42px on a phone and 64px on a wide screen, follows the venue's text size, and is at most 16% of the width", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  const el = mount();
  const probe = document.createElement("span");
  probe.style.fontSize = "var(--wt-font-size-news)";
  el.append(probe);
  const sizes: [string, string][] = [];
  try {
    for (const [width, height, text] of [
      [390, 844, ""],
      [1280, 800, ""],
      [768, 1024, ""],
      [844, 390, ""],
      [390, 844, "20px"],
      [1280, 800, "21px"],
      [320, 568, "28px"],
    ] as const) {
      await page.viewport(width, height);
      if (text) el.style.setProperty("--wt-font-size-md", text);
      else el.style.removeProperty("--wt-font-size-md");
      sizes.push([`${width}x${height} ${text}`.trim(), getComputedStyle(probe).fontSize]);
    }
  } finally {
    await page.viewport(before.width, before.height);
  }
  expect(sizes).toEqual([
    ["390x844", "42px"],
    ["1280x800", "64px"],
    ["768x1024", "42px"],
    ["844x390", "42px"],
    ["390x844 20px", "60px"],
    ["1280x800 21px", "96px"],
    ["320x568 28px", "51.2px"],
  ]);
});

test("the Google button sets Google Sans Medium on 20px lines, with a 20px mark 10px from its label", () => {
  const el = mount();
  const probe = document.createElement("span");
  probe.style.display = "block";
  probe.style.fontFamily = "var(--wt-font-family-google)";
  probe.style.fontWeight = "var(--wt-google-button-font-weight)";
  probe.style.fontSize = "var(--wt-google-button-font-size)";
  probe.style.width = "var(--wt-google-mark-size)";
  probe.style.columnGap = "var(--wt-google-mark-gap)";
  probe.style.lineHeight = "var(--wt-google-button-line-height)";
  el.appendChild(probe);
  const style = getComputedStyle(probe);
  expect(style.fontFamily).toMatch(/^"Google Sans", /);
  expect(style.fontFamily.replace(/^"Google Sans", /, "")).toBe(token(el, "--wt-font-family"));
  expect(style.fontWeight).toBe("500");
  expect(style.fontSize).toBe("14px");
  expect(style.width).toBe("20px");
  expect(style.columnGap).toBe("10px");
  expect(style.lineHeight).toBe("20px");
});

test("dialog max width is 48rem, capped at 90% of the viewport", () => {
  const el = mount();
  expect(token(el, "--wt-dialog-max-width")).toBe("min(90vw, 48rem)");
});

test("the wide modal is 64rem wide, and a dialog keeps its own 48rem", () => {
  const el = mount();
  expect(token(el, "--wt-modal-max-width")).toBe("64rem");
  el.style.setProperty("--wt-modal-max-width", "10rem");
  expect(token(el, "--wt-dialog-max-width")).toBe("min(90vw, 48rem)");
});

test("a modal's form is 36rem wide, and a field outside a modal has no cap", () => {
  const el = mount();
  expect(token(el, "--wt-form-max-width")).toBe("36rem");
  expect(token(el, "--wt-field-max-width")).toBe("none");
});

test("a modal's form is narrower than the modal, and wider than a phone", () => {
  // Wider than a 390px phone, so a phone's modal gives its fields its whole width as before; narrower
  // than the wide modal, or capping a field in one would change nothing.
  const el = mount();
  const probe = document.createElement("div");
  probe.style.position = "fixed";
  el.appendChild(probe);
  const px = (length: string) => {
    probe.style.width = length;
    return probe.getBoundingClientRect().width;
  };
  expect(px("var(--wt-form-max-width)")).toBeGreaterThan(390);
  expect(px("var(--wt-form-max-width)")).toBeLessThan(px("var(--wt-modal-max-width)"));
});

/** Resolves a length to pixels inside a token root. */
function lengthPx(el: HTMLElement, length: string): number {
  const probe = document.createElement("div");
  probe.style.position = "fixed";
  probe.style.width = length;
  el.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

test("the modal sizes run compact, then standard, then wide", () => {
  const el = mount();
  const compact = lengthPx(el, "var(--wt-modal-compact-width)");
  const standard = lengthPx(el, "var(--wt-modal-standard-width)");
  const wide = lengthPx(el, "var(--wt-modal-max-width)");
  expect(compact).toBe(448);
  expect(standard).toBe(672);
  expect(compact).toBeLessThan(standard);
  expect(standard).toBeLessThan(wide);
});

test("the medium modal height is 32rem, 512px", () => {
  const el = mount();
  expect(token(el, "--wt-modal-medium-height")).toBe("32rem");
  expect(lengthPx(el, "var(--wt-modal-medium-height)")).toBe(512);
});

test("a standard modal holds a form at the form width beside a classic scrollbar", () => {
  // The dialog is border-box with a 1px border each side and --wt-space-5 of inline padding at its
  // widest; 17px is the allowance for a classic (always-shown) scrollbar, and a long editor's body
  // always scrolls.
  const el = mount();
  const content =
    lengthPx(el, "var(--wt-modal-standard-width)") -
    2 * 1 -
    2 * lengthPx(el, "var(--wt-space-5)") -
    17;
  expect(content).toBeGreaterThanOrEqual(lengthPx(el, "var(--wt-form-max-width)"));
});

test("a name cell may grow wider than the controls that sit beside it", () => {
  // The cap exists to make a long name WRAP, not to squeeze the row: a value at or below the tap
  // minimum would make the name column narrower than the switch or menu button next to it, which is
  // the opposite of what it is for.
  const el = mount();
  expect(parseInt(token(el, "--wt-cell-name-max-width"), 10)).toBeGreaterThan(
    parseInt(token(el, "--wt-tap-min"), 10),
  );
});

test("a stepper's number box is never narrower than the tap target", () => {
  // The box is what a wt-number-stepper hands focus to, so it is held to the tap minimum.
  const el = mount();
  expect(lengthPx(el, "var(--wt-stepper-field-width)")).toBeGreaterThanOrEqual(
    parseInt(token(el, "--wt-tap-min"), 10),
  );
});

test("a stepper's buttons are 24px wide, WCAG 2.2's level AA minimum target", () => {
  const el = mount();
  expect(token(el, "--wt-stepper-button-width")).toBe("24px");
});

test("a slider's thumb size is 16px", () => {
  const el = mount();
  expect(token(el, "--wt-slider-thumb-size")).toBe("16px");
});

test("the framed camera is 230px high, its 34px corner brackets drawn in 4px lines, 40px from its top and bottom and 70px from its sides", () => {
  const el = mount();
  expect(token(el, "--wt-camera-height")).toBe("230px");
  expect(token(el, "--wt-camera-bracket-size")).toBe("34px");
  expect(token(el, "--wt-camera-bracket-line")).toBe("4px");
  expect(token(el, "--wt-camera-bracket-inset-block")).toBe("40px");
  expect(token(el, "--wt-camera-bracket-inset-inline")).toBe("70px");
});

test("a help badge is a 24px target around a 20px circle", () => {
  const el = mount();
  expect(token(el, "--wt-help-badge-target")).toBe("24px");
  expect(token(el, "--wt-help-badge-size")).toBe("20px");
});

test("the narrowest stepper box is 88px", () => {
  const el = mount();
  expect(lengthPx(el, "var(--wt-stepper-field-width)")).toBe(88);
});

test("a field box is never shorter than the tap target", () => {
  const el = mount();
  expect(parseInt(token(el, "--wt-field-height"), 10)).toBeGreaterThanOrEqual(
    parseInt(token(el, "--wt-tap-min"), 10),
  );
});

test("minimum tap target is at least 44px", () => {
  const el = mount();
  const tap = parseInt(token(el, "--wt-tap-min"), 10);
  expect(tap).toBeGreaterThanOrEqual(44);
});

test("disabled opacity is a valid, visibly-dimmed opacity value", () => {
  // Strictly between 0 and 1: 0 would hide a disabled control entirely (it must stay visible,
  // just dimmed), and 1 would give disabled controls no visual distinction at all.
  const el = mount();
  const opacity = Number(token(el, "--wt-opacity-disabled"));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
});

test("hover opacity is a valid, visibly-dimmed opacity value", () => {
  // Same reasoning as the disabled-opacity test above: strictly between 0 and 1 so a hovered
  // control stays visible (not hidden) but visibly distinct from its resting state.
  const el = mount();
  const opacity = Number(token(el, "--wt-opacity-hover"));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
});

test("deployment rules override the token layer's defaults", () => {
  const el = mount();
  el.classList.add("wt-structure-override-target");

  // First, prove the token layer itself is supplying the default value.
  // Without this, the override assertion below would pass even if the
  // token layer defined nothing at all.
  expect(token(el, "--wt-radius-md")).toBe("8px");

  // Then prove a selector-based deployment rule — the way retheming
  // actually works (see "Retheming a deployment" in
  // docs/developers/design-system.md, e.g. `#app { --wt-radius-md: 0px; }`)
  // — overrides that default. This must be a stylesheet rule competing with
  // the `:where()`-wrapped token definitions, not an inline style: an
  // inline style always wins for a custom property regardless of whether
  // any rule defines it, so it can't distinguish "a deployment override
  // beats the token layer" from "there is no token layer at all".
  overrideSheet = new CSSStyleSheet();
  overrideSheet.replaceSync(".wt-structure-override-target { --wt-radius-md: 0px; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, overrideSheet];

  expect(token(el, "--wt-radius-md")).toBe("0px");
});

test("deployment rules override the token layer's defaults even when data-theme is set", () => {
  // A deployment override like `.brand { --wt-color-primary: purple }` (specificity 0,1,0) must
  // beat colors.css's data-theme blocks while data-theme is set. The structure-token test above
  // never catches this: structure.css has no data-theme-scoped rules. Only a colour token — which
  // colors.css does define per data-theme — can prove this.
  const el = mount();
  el.classList.add("wt-color-override-target");
  el.setAttribute("data-theme", "light");

  // First, prove the token layer itself is supplying the default value for this theme.
  expect(token(el, "--wt-color-primary")).toBe("#007392");

  overrideSheet = new CSSStyleSheet();
  overrideSheet.replaceSync(".wt-color-override-target { --wt-color-primary: purple; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, overrideSheet];

  expect(token(el, "--wt-color-primary")).toBe("purple");

  // And the override must keep winning under the dark theme too — not just light.
  el.setAttribute("data-theme", "dark");
  expect(token(el, "--wt-color-primary")).toBe("purple");
});

test.each(["light", "dark"] as const)(
  "a pill switched on by another choice is the text colour at 8 percent over the surface, and the text colour stays readable on it (%s)",
  (theme) => {
    const el = mount();
    el.setAttribute("data-theme", theme);
    const probe = document.createElement("span");
    el.append(probe);
    const painted = (value: string) => {
      probe.style.backgroundColor = value;
      return getComputedStyle(probe).backgroundColor;
    };
    const pale = painted("var(--wt-color-pill-derived)");
    expect(pale).toBe(
      painted("color-mix(in srgb, var(--wt-color-text) 8%, var(--wt-color-surface))"),
    );
    expect(pale).not.toBe(painted("var(--wt-color-surface)"));
    const channels = pale.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)$/);
    expect(channels, pale).not.toBeNull();
    const hex = `#${channels!
      .slice(1)
      .map((part) =>
        Math.round(Number(part) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
    expect(contrastRatio(token(el, "--wt-color-text"), hex)).toBeGreaterThanOrEqual(4.5);
  },
);

test("settings stack through 48rem and align notes with the value on wider screens", async () => {
  const { innerWidth, innerHeight } = window;
  const el = mount();
  const grid = document.createElement("dl");
  grid.style.cssText =
    "display:grid;width:600px;grid-template-columns:var(--wt-settings-columns);gap:var(--wt-settings-gap);margin-inline-start:var(--wt-settings-note-indent);margin-bottom:var(--wt-settings-value-space)";
  el.append(grid);
  try {
    for (const width of [768, 769]) {
      await page.viewport(width, 800);
      const style = getComputedStyle(grid);
      expect([
        style.gridTemplateColumns,
        style.gap,
        style.marginInlineStart,
        style.marginBottom,
      ]).toEqual(
        width === 768
          ? ["600px", "4px", "0px", "8px"]
          : ["260px 324px", "12px 16px", "276px", "0px"],
      );
    }
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

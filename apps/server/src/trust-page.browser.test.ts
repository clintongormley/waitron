import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { renderTrustPage, type TrustPageInput } from "./trust-page.js";
import { DEVICE_HELP, type DeviceId } from "./trust-page-devices.js";
import { CONNECTION_DEVICE_ES } from "./i18n/connection-bootstrap-page.js";
import { TRUST_PAGE_WORDS } from "./i18n/trust-page.js";

let browser: Browser | undefined;
beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
});

const base: TrustPageInput = {
  reachUrls: ["https://waitron.local"],
  caAvailable: true,
  previousCertificate: { name: "waitron-setup-ca", fingerprint: "CC:DD", thumbprint: "ABCD" },
  caDownloadPath: "/ca.crt",
  httpsUrl: "https://waitron.local",
  device: "linux",
};
it("underlines only the other languages on the connection page", () =>
  withPage(
    {},
    { ...base, connection: { state: "repair-required", trust: "retained", caAvailable: true } },
    async (page) => {
      expect(
        await page
          .locator(".box-languages a")
          .evaluateAll((links) => links.map((link) => getComputedStyle(link).textDecorationLine)),
      ).toEqual(["underline", "underline", "none", "underline", "underline"]);
    },
  ));

const TOUCH: BrowserContextOptions = { hasTouch: true, isMobile: true };
const DESKTOP: BrowserContextOptions = { hasTouch: false, isMobile: false };

it("emphasises “securely” in italics in the certificate heading colour", () =>
  withPage(DESKTOP, base, async (page) => {
    const heading = page.locator("h1");
    const color = await heading.evaluate((element) => getComputedStyle(element).color);
    const word = heading.locator(".accent");
    expect(await word.evaluate((element) => getComputedStyle(element).color)).toBe(color);
    expect(await word.evaluate((element) => getComputedStyle(element).fontStyle)).toBe("italic");
  }));

it("identifies the exact Windows certificate to remove", () =>
  withPage(
    DESKTOP,
    {
      ...base,
      device: "windows",
      certificateName: "Waitron box 2026-11-26 0123456789ab",
      fingerprint: "AA:BB",
      previousCertificate: { name: "waitron-setup-ca", fingerprint: "CC:DD", thumbprint: "ABCD" },
    },
    async (page) => {
      const removal = await page.locator("section").first().textContent();
      expect(removal).toContain("waitron-setup-ca");
      expect(removal).toContain("CC:DD");
      expect(removal).toMatch(/Thumbprint[\s\S]*ABCD/);
      expect(removal).toContain("If a spare or another box still uses the previous certificate");
      expect(removal).toContain("For a spare, wait until it has been reset and rejoined.");
      expect(await page.locator("section").nth(1).textContent()).toContain(
        "Waitron box 2026-11-26 0123456789ab",
      );
    },
  ));

it("offers only installation when this box cannot identify a previous certificate", () =>
  withPage(TOUCH, { ...base, previousCertificate: undefined }, async (page) => {
    expect(await page.locator("h2").allTextContents()).toEqual([
      "1. Get the certificate",
      `2. ${DEVICE_HELP.android.heading}`,
      "3. Open Waitron",
    ]);
    expect(await page.locator("main").textContent()).toContain(
      "Leave installed certificates alone",
    );
  }));

async function withPage(
  options: BrowserContextOptions,
  input: TrustPageInput,
  check: (page: Page) => Promise<void>,
  init?: () => void,
): Promise<void> {
  const context = await browser!.newContext(options);
  try {
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    await page.route("http://waitron.local/**", (route) =>
      route.fulfill({ contentType: "text/html", body: renderTrustPage(input) }),
    );
    await page.goto("http://waitron.local/setup/trust");
    await check(page);
  } finally {
    await context.close();
  }
}

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "keeps the certificate filename on one line on a phone in %s",
  (locale) =>
    withPage(
      { ...TOUCH, viewport: { width: 390, height: 844 } },
      { ...base, locale },
      async (page) => {
        const file = page.getByText("waitron-ca.crt", { exact: true });
        expect(await file.evaluate((node) => node.getClientRects().length)).toBe(1);
      },
    ),
);

it.each(["trust", "recovery"])(
  "opens and closes the %s guide by keyboard with scripts off",
  (surface) => {
    const recovery = surface === "recovery";
    const connection = { state: "repair-required", trust: "retained", caAvailable: true } as const;
    const options = {
      ...DESKTOP,
      viewport: { width: 390, height: 844 },
      javaScriptEnabled: false,
      reducedMotion: "reduce",
    } as const;
    const selector = recovery ? "details[data-device=linux] > summary" : "details.others > summary";
    return withPage(options, recovery ? { ...base, connection } : base, async (page) => {
      const heading = page.locator(selector);
      async function check(open: boolean) {
        const marker = await heading.evaluate((summary) => {
          const style = getComputedStyle(summary, "::after");
          const visible =
            style.content === '""' &&
            style.maskImage.includes("data:image/svg+xml") &&
            style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
            style.width === "12px" &&
            getComputedStyle(summary).justifyContent === "space-between";
          return [
            summary.parentElement!.hasAttribute("open"),
            style.rotate,
            style.transitionDuration,
            visible,
          ];
        });
        expect(marker).toEqual([open, open ? "180deg" : "0deg", "0s", true]);
      }
      await check(recovery);
      await heading.press("Enter");
      await check(!recovery);
      await heading.press("Space");
      await check(recovery);
      const focusRing = await heading.evaluate((summary) => getComputedStyle(summary).outlineStyle);
      expect(focusRing).toBe("solid");

      if (!recovery) await heading.press("Enter");
      const wrapped = page.getByText(DEVICE_HELP.android.summary, { exact: true });
      const spacing = await wrapped.evaluate((summary) => {
        const range = document.createRange();
        range.selectNodeContents(summary);
        const row = summary.getBoundingClientRect();
        const text = range.getBoundingClientRect();
        return {
          lines: range.getClientRects().length,
          gap: Math.min(text.top - row.top, row.bottom - text.bottom),
        };
      });
      expect(spacing.lines).toBeGreaterThan(1);
      expect(spacing.gap).toBeGreaterThanOrEqual(8);
    });
  },
);

async function expectStepsFor(page: Page, device: DeviceId, other: DeviceId): Promise<void> {
  const help = DEVICE_HELP[device];
  expect(await page.locator("h2").allTextContents()).toEqual([
    "1. Remove this box’s previous certificate",
    "2. Get the certificate",
    `3. ${help.heading}`,
    "4. Open Waitron",
  ]);
  for (const [section, lines] of [
    ["1. Remove", help.removal],
    ["3. Install", help.install],
  ] as const)
    expect(
      await page
        .locator("section", { hasText: section })
        .locator("li")
        .evaluateAll((items) => items.map((item) => item.innerHTML)),
    ).toEqual(lines);
  const summaries = await page.locator("details.others details summary").allTextContents();
  expect(summaries).toContain(DEVICE_HELP[other].summary);
  expect(summaries).not.toContain(help.summary);
  expect(await page.getByRole("link", { name: "Download the certificate" }).isVisible()).toBe(true);
}

it("shows a touch device guessed as Linux the Android steps as its own", () =>
  withPage(TOUCH, base, (page) => expectStepsFor(page, "android", "linux")));

it("replaces the Spanish Linux guide with Spanish Android steps on a touch device", () =>
  withPage(TOUCH, { ...base, locale: "es" }, async (page) => {
    const android = CONNECTION_DEVICE_ES.android;
    expect(await page.locator("#steps h2").allTextContents()).toContain(`3. ${android.heading}`);
    expect(await page.locator("#steps section").first().textContent()).toContain(
      android.removal[0],
    );
    expect(await page.getByRole("link", { name: TRUST_PAGE_WORDS.es.download }).isVisible()).toBe(
      true,
    );
  }));

it("leaves a Linux PC its own steps", () =>
  withPage(DESKTOP, base, (page) => expectStepsFor(page, "linux", "android")));

it("leaves the guessed steps in place when the page's script cannot run", () =>
  withPage({ ...TOUCH, javaScriptEnabled: false }, base, (page) =>
    expectStepsFor(page, "linux", "android"),
  ));

it("leaves a Linux laptop with a touchscreen and a mouse its own steps", () =>
  withPage(
    DESKTOP,
    base,
    async (page) => {
      expect(await page.evaluate("navigator.maxTouchPoints")).toBe(10);
      expect(await page.evaluate("matchMedia('(pointer: coarse)').matches")).toBe(false);
      await expectStepsFor(page, "linux", "android");
    },
    () => Object.defineProperty(navigator, "maxTouchPoints", { get: () => 10 }),
  ));

it("leaves a coarse pointer with no touchscreen the Linux steps", () =>
  withPage(
    TOUCH,
    base,
    async (page) => {
      expect(await page.evaluate("matchMedia('(pointer: coarse)').matches")).toBe(true);
      await expectStepsFor(page, "linux", "android");
    },
    () => Object.defineProperty(navigator, "maxTouchPoints", { get: () => 0 }),
  ));

it("leaves a touch device guessed as Firefox on Linux those steps", () =>
  withPage(TOUCH, { ...base, device: "firefox-linux" }, (page) =>
    expectStepsFor(page, "firefox-linux", "android"),
  ));

it("uses the box button look for a certificate download and a secondary Continue", () =>
  withPage(DESKTOP, { ...base, device: "windows" }, async (page) => {
    const download = page.locator("a[download]");
    const proceed = page.locator(".continue a");
    expect
      .soft(await download.evaluate((link) => getComputedStyle(link).backgroundColor))
      .toBe("rgb(0, 115, 146)");
    expect
      .soft(await proceed.evaluate((link) => getComputedStyle(link).backgroundColor))
      .toBe("rgb(255, 255, 255)");
    expect(await proceed.evaluate((link) => getComputedStyle(link).borderRadius)).toBe("8px");
  }));

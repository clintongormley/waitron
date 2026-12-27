import { chromium, type Page } from "playwright";
import { expect, it } from "vitest";

it("keeps the countdown and focus while changing language and sends one action per press", async () => {
  const { installerPage } = await import(
    new URL("../../../scripts/box/installer-page.mts", import.meta.url).href
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    let keyboardConnected = true;
    await page.route("http://box.test/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: installerPage({
          stage: "erase-countdown",
          disk: "windows",
          keyboardConnected,
          showStopKey: keyboardConnected,
          remainingSeconds: 52,
        }),
      }),
    );
    await page.goto("http://box.test/");
    await page.evaluate(() =>
      document.addEventListener("installer-key", () =>
        document.body.append(document.createElement("output")),
      ),
    );
    const focused = () => page.evaluate(() => document.activeElement?.matches(".screen button"));
    expect(await focused()).toBe(true);
    for (const lang of ["eu-ES", "gl-ES", "ca-ES"]) {
      await page.keyboard.press("ArrowRight");
      expect(await page.locator("html").getAttribute("lang")).toBe(lang);
      expect(await focused()).toBe(true);
    }
    await page.keyboard.press("ArrowLeft");
    expect(await page.locator("html").getAttribute("lang")).toBe("gl-ES");
    await page.locator('button[lang="en-GB"]').click();
    expect(await page.getByRole("navigation", { name: "Language" }).count()).toBe(1);
    expect(await page.textContent("h1")).toBe("Windows will be erased to install Waitron");
    expect(await page.textContent(".big")).toBe("52 s");
    const actions = page.locator("output");
    expect(await actions.count()).toBe(0);
    for (const key of ["Enter", "Space", "a"]) await page.keyboard.press(key);
    await page.getByRole("button", { name: "Stop" }).click();
    expect(await actions.count()).toBe(4);
    keyboardConnected = false;
    await page.reload();
    expect(await page.textContent("h1")).toBe("Windows will be erased to install Waitron");
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    expect(await page.locator("button").count()).toBe(0);
  } finally {
    await browser.close();
  }
});

it("sends each button's own choice once and ignores other keys, on the box and on a phone", async () => {
  const { installerPage } = await import(
    new URL("../../../scripts/box/installer-page.mts", import.meta.url).href
  );
  const browser = await chromium.launch();
  try {
    const asking = { stage: "not-locked", notLocked: "no-tpm" };
    let shown: object = asking;
    const open = async (options: object) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(2500);
      await page.route("http://box.test/", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: installerPage({ ...shown, keyboardConnected: true, showStopKey: true }, options),
        }),
      );
      await page.addInitScript(() => {
        for (const type of ["installer-choice", "installer-key"])
          document.addEventListener(type, (event) => {
            const sent = document.createElement("output");
            sent.textContent = (event as CustomEvent).detail ?? type;
            document.body.append(sent);
          });
      });
      await page.goto("http://box.test/");
      const sent = () => page.locator("output").allTextContents();
      const focused = () =>
        page.evaluate(() => (document.activeElement as HTMLElement).dataset.choice);
      return { page, sent, focused };
    };

    const expectTapSizes = async (page: Page) => {
      for (const button of await page.locator("button").all()) {
        const { width, height } = (await button.boundingBox())!;
        expect(width).toBeGreaterThanOrEqual(44);
        expect(height).toBeGreaterThanOrEqual(44);
      }
    };

    const { page, sent, focused } = await open({});
    await expectTapSizes(page);
    expect(await focused()).toBe("continue");
    for (const key of ["a", "Escape", "ArrowDown", "Shift", "5"]) await page.keyboard.press(key);
    expect(await sent()).toEqual([]);
    await page.keyboard.press("ArrowRight");
    expect(await page.locator("html").getAttribute("lang")).toBe("eu-ES");
    expect(await focused()).toBe("continue");
    await page.keyboard.press("Shift+Tab");
    expect(await focused()).toBe("power-off");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
    expect(await focused()).toBe("power-off");
    expect(await sent()).toEqual([]);
    await page.reload();
    expect(await focused()).toBe("power-off");

    // Playwright sends a second "down" of a key already down as a repeat.
    const press = async (key: string, { keyboard } = page) => {
      await keyboard.down(key);
      await keyboard.down(key);
      await keyboard.up(key);
    };
    for (const key of ["Enter", "Space"]) await press(key);
    await page.keyboard.press("Tab");
    for (const key of ["Enter", "Space"]) await press(key);
    const expected = ["power-off", "power-off", "continue", "continue"];
    expect(await sent()).toEqual(expected);
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    expect(await sent()).toEqual([...expected, "power-off", "continue"]);

    // A language chosen with Enter must not leave that Enter on Continue.
    await page.locator('button[lang="gl-ES"]').focus();
    await page.keyboard.press("Enter");
    expect(await page.locator("html").getAttribute("lang")).toBe("gl-ES");
    const language = page.locator('button[lang="gl-ES"]:focus');
    expect(await language.count()).toBe(1);
    await page.reload();
    expect(await language.count()).toBe(1);
    await page.keyboard.press("ArrowLeft");
    expect(await page.locator('button[lang="eu-ES"]:focus').count()).toBe(1);
    expect(await page.locator("html").getAttribute("lang")).toBe("eu-ES");
    shown = { stage: "erase-countdown", remainingSeconds: 60 };
    await page.reload();
    expect(await page.locator(".screen button:focus").count()).toBe(1);
    shown = asking;
    await page.reload();
    expect(await focused()).toBe("continue");

    const phone = await open({ phone: true, language: "en-GB" });
    expect(await phone.page.locator("button:focus").count()).toBe(0);
    await phone.page.keyboard.press("ArrowRight");
    expect(await phone.page.locator("html").getAttribute("lang")).toBe("en-GB");
    await phone.page.locator('button[lang="ca-ES"]').click();
    expect(await phone.page.locator("html").getAttribute("lang")).toBe("ca-ES");
    await phone.page.locator(".screen button").click();
    expect(await phone.sent()).toEqual(["continue"]);
    await phone.page.locator(".screen button").focus();
    await press("Enter", phone.page);
    expect(await phone.sent()).toEqual(["continue", "continue"]);
    await press("Space", phone.page);
    expect(await phone.sent()).toEqual(["continue", "continue", "continue"]);
    expect(
      await phone.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await expectTapSizes(phone.page);
    await phone.page.reload();
    expect(await phone.page.locator("button:focus").count()).toBe(0);
  } finally {
    await browser.close();
  }
});

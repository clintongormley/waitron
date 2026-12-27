import { chromium } from "playwright";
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

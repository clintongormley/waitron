import { Hono } from "hono";
import { chromium } from "playwright";
import { expect, it } from "vitest";
import type { FirstSetupState } from "@waitron/provisioning";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { mountBoxScreen } from "./box-screen-page.js";
import type { ServerConfig } from "./config.js";
import { useSetupStateDir } from "./testing/setup-state-dir.js";

const stateDir = useSetupStateDir();

it("keeps the display through network changes and restart, then opens Dashboard", async () => {
  const app = new Hono();
  let addresses: string[] = [];
  let conflict = false;
  let claim: FirstSetupState | null = null;
  const config: Pick<ServerConfig, "stateDir" | "node"> = { stateDir };
  mountBoxScreen(
    app,
    config,
    () => true,
    () => addresses,
    () => (conflict ? "other-box-answers" : "no-other-box"),
    { read: async () => claim },
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    let restarting = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (restarting) return route.abort();
      if (url.pathname === "/") return route.fulfill({ body: "Dashboard" });
      const answer = await app.request(url.href);
      await route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(answer.headers),
        body: await answer.text(),
      });
    });
    await page.goto("https://waitron.local/box-screen");
    const text = () => page.locator("main").innerText();
    expect(await text()).toContain("Connect this box to the network");
    expect(await page.locator(".code").count()).toBe(0);
    addresses = ["192.168.1.20", "10.0.0.1"];
    const updated = (part: string) => expect.poll(text, { timeout: 5000 }).toContain(part);
    await updated("192.168.1.20");
    expect(await text()).toContain("waitron.local");
    expect(await page.locator(".code svg").evaluate((el) => el.innerHTML)).toBe(
      await page.evaluate(
        (svg) => new DOMParser().parseFromString(svg, "text/html").querySelector("svg")!.innerHTML,
        qrSvg("http://192.168.1.20/setup/trust"),
      ),
    );
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(720);
    conflict = true;
    addresses = ["10.0.0.2"];
    await updated("10.0.0.2");
    expect(await text()).not.toContain("waitron.local");
    claim = { status: "claimed" } as FirstSetupState;
    await updated("This box is being set up");
    expect(await text()).toContain("10.0.0.2");
    claim = { status: "abandoned", consumptionIntent: false } as FirstSetupState;
    await updated("Set up this box from a phone or computer");
    restarting = true;
    await page.waitForEvent("requestfailed", {
      predicate: (r) => r.url().includes("refresh"),
      timeout: 5000,
    });
    expect(await text()).toContain("10.0.0.2");
    config.node = {} as NonNullable<ServerConfig["node"]>;
    restarting = false;
    await page.waitForURL("https://waitron.local/", { timeout: 5000 });
  } finally {
    await browser.close();
  }
}, 40_000);

it("opens the waiting page when the restored server needs a peer before Dashboard", async () => {
  const { waitingPageRoute } = await import("./waiting-page.js");
  const waiting = new Hono();
  waitingPageRoute(
    async () => ["North"],
    () => {},
  )(waiting);
  const setup = new Hono();
  mountBoxScreen(
    setup,
    { stateDir },
    () => true,
    () => [],
    () => "not-asked",
    { read: async () => null },
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const request = route.request();
      const server = request.url().endsWith("/box-screen") ? setup : waiting;
      const response = await server.request(request.url(), { headers: request.headers() });
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    });
    await page.goto("https://waitron.local/box-screen");
    await page.waitForURL("https://waitron.local/", { timeout: 5000 });
    expect(await page.locator("main").innerText()).toContain("North");
    await page.goto("https://waitron.local/#box-guides");
    await page.route("https://waitron.local/", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main>Dashboard</main>" }),
    );
    await page.getByText("Dashboard").waitFor({ timeout: 8000 });
    expect(page.url()).toBe("https://waitron.local/#box-guides");
  } finally {
    await browser.close();
  }
}, 15_000);

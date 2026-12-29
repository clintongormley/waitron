import { mkdir, writeFile, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { chromium } from "playwright";
import { expect, it, vi } from "vitest";
import type { FirstSetupState } from "@waitron/provisioning";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { BOX_SCREEN } from "./i18n/box-screen-page.js";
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
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(8500);
    let chooseBeforeReply = false;
    let restarting = false;
    let stalled = false;
    let wholePage = false;
    let server = app;
    const local = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (wholePage) {
        wholePage = false;
        return route.fulfill({ contentType: "text/html", body: "<main>Setup</main>" });
      }
      if (stalled) {
        stalled = false;
        return;
      }
      if (restarting) return route.abort();
      if (url.pathname === "/") return route.fulfill({ body: "Dashboard" });
      const answer = await server.request(url.href, {}, local);
      if (chooseBeforeReply) {
        chooseBeforeReply = false;
        await page.locator('button[lang="es-ES"]').click();
      }
      await route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(answer.headers),
        body: await answer.text(),
      });
    });
    await page.goto("https://waitron.local/box-screen");
    const text = () => page.locator("main").innerText();
    const nav = page.locator(".box-languages");
    const choices = nav.getByRole("button");
    const selected = nav.locator('[aria-pressed="true"]');
    const heading = () => page.locator("h1").innerText();
    expect(
      await choices.evaluateAll((buttons) => buttons.map((b) => b.getAttribute("lang"))),
    ).toEqual(["ca-ES", "ca-ES-valencia", "en-GB", "es-ES", "gl-ES"]);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      expect(
        await choices.evaluateAll((buttons) =>
          buttons.every((button) => {
            const rect = button.getBoundingClientRect();
            return (
              rect.width >= 44 &&
              rect.height >= 44 &&
              [-21, 21].every((dx) =>
                [-21, 21].every(
                  (dy) =>
                    document.elementFromPoint(
                      rect.x + rect.width / 2 + dx,
                      rect.y + rect.height / 2 + dy,
                    ) === button,
                ),
              )
            );
          }),
        ),
      ).toBe(true);
    }
    expect(await selected.getAttribute("lang")).toBe("es-ES");
    expect(await heading()).toBe(BOX_SCREEN["es-ES"].offline);
    await page.keyboard.press("ArrowRight");
    expect(await heading()).toBe(BOX_SCREEN["gl-ES"].offline);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press("ArrowRight");
    expect(await heading()).toBe(BOX_SCREEN["ca-ES"].offline);
    await page.keyboard.press("ArrowLeft");
    expect(await heading()).toBe(BOX_SCREEN["gl-ES"].offline);
    await page.keyboard.press("Shift+ArrowLeft");
    expect(await selected.getAttribute("lang")).toBe("gl-ES");
    await choices.nth(1).tap();
    expect(await heading()).toBe(BOX_SCREEN["ca-ES-valencia"].offline);
    await choices.nth(1).focus();
    await page.keyboard.press("ArrowRight");
    expect(await selected.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await nav.getAttribute("aria-label")).toBe("Language");
    expect(await text()).toContain("Connect this box to the network");
    expect(await page.locator(".code").count()).toBe(0);
    chooseBeforeReply = true;
    addresses = ["192.168.1.20", "10.0.0.1"];
    const updated = (part: string) => expect.poll(text, { timeout: 8500 }).toContain(part);
    await updated("192.168.1.20");
    expect(await heading()).toBe(BOX_SCREEN["es-ES"].invite);
    expect(await page.locator(".how").innerText()).toBe(BOX_SCREEN["es-ES"].how);
    await choices.nth(2).click();
    expect(await page.locator("html").getAttribute("lang")).toBe("en-GB");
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
    const dir = join(stateDir, "flows/setup");
    await mkdir(dir, { recursive: true });
    const operation = join(dir, "operation.json");
    await writeFile(operation, "{}");
    await updated("This box is being set up");
    expect(await text()).toContain("10.0.0.2");
    await unlink(operation);
    await mkdir(operation);
    expect(await (await app.request("/box-screen")).text()).toContain("This box is being set up");
    await rmdir(operation);
    await updated("Set up this box from a phone or computer");
    const { resolveFirstSetupEntry } = await import("./first-setup-entry.js");
    const reach = await import("./box-reach.js");
    const ips = vi.spyOn(reach, "listBoxIpv4").mockReturnValue(addresses);
    const venueDir = join(stateDir, "venue");
    await mkdir(venueDir);
    await writeFile(join(dir, "record.json"), "{}");
    const entry = await resolveFirstSetupEntry({ stateDir, venueDir }, {});
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    server = entry.app;
    expect((await server.request("/box-screen")).status).toBe(404);
    await updated("This box is being set up");
    expect(await text()).toContain("10.0.0.2");
    expect(await page.locator(".address").innerText()).toBe("10.0.0.2");
    expect(await text()).not.toContain("waitron.local");
    server = app;
    ips.mockRestore();
    await updated("Set up this box from a phone or computer");
    wholePage = true;
    await page.waitForRequest("**/box-screen?refresh");
    stalled = true;
    await page.waitForRequest("**/box-screen?refresh");
    addresses = ["10.0.0.3"];
    await expect.poll(text, { timeout: 13000 }).toContain("10.0.0.3");
    restarting = true;
    await page.waitForEvent("requestfailed", {
      predicate: (r) => r.url().includes("refresh"),
      timeout: 8500,
    });
    expect(await text()).toContain("10.0.0.3");
    expect(await heading()).toBe(BOX_SCREEN["en-GB"].invite);
    config.node = {} as NonNullable<ServerConfig["node"]>;
    restarting = false;
    await page.waitForURL("https://waitron.local/", { timeout: 8500 });
  } finally {
    await browser.close();
  }
}, 180_000);

it("leaves recovery for setup, then waits for a peer before Dashboard", async () => {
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
    page.setDefaultTimeout(8500);
    const { recoveryApp } = await import("./recovery-surface.js");
    const { FRESH } = await import("./recovery-state.js");
    const { NO_SECRETS } = await import("./testing/no-secrets.js");
    const recovery = recoveryApp({
      state: FRESH,
      knownSecrets: NO_SECRETS,
      logDir: stateDir,
      onRetry: vi.fn(),
      restore: { roots: { stateDir, venueDir: stateDir }, onFinished: vi.fn() },
    });
    const local = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    expect((await recovery.request("/box-screen")).status).toBe(404);
    const landing = await recovery.request("/box-screen", {}, local);
    expect(landing.headers.get("location")).toBe("/");
    let next = setup;
    await page.route("**/*", async (route) => {
      const request = route.request();
      const response = await next.request(request.url(), { headers: request.headers() }, local);
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    });
    await page.goto("https://waitron.local/box-screen");
    next = recovery;
    await page.waitForURL("https://waitron.local/", { timeout: 8500 });
    const retry = page.locator('form[action^="/recovery-api/retry"]');
    await retry.waitFor();
    expect(await page.getByRole("link", { name: "Report a problem" }).count()).toBe(0);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole("link", { name: "Technical details" }).click();
    expect(await page.getByRole("link", { name: "Download details" }).count()).toBe(0);
    expect(await page.locator("h2").last().innerText()).toBe("Log");
    expect((await page.locator("h2").last().boundingBox())!.x).toBeGreaterThan(700);
    await page.getByRole("link", { name: "Back" }).click();
    const poll = await page.waitForResponse("**/report-sent*");
    expect(poll.status()).toBe(204);
    const form = { method: "POST", body: new URLSearchParams({ choice: "keep" }) };
    const answer = await recovery.request("/recovery-api/restore/discard", form, local);
    const answered = await browser.newPage();
    await answered.setContent(await answer.text());
    expect(await answered.getByRole("heading", { level: 1 }).count()).toBe(1);
    expect(await answered.getByRole("link", { name: "Report a problem" }).count()).toBe(0);
    await retry.waitFor();
    next = waiting;
    await page.getByText(/North/).first().waitFor();
    next = recovery;
    await recovery.request("/recovery-api/retry", { method: "POST" }, local);
    await page.reload();
    await page.getByText("The box is restarting").waitFor();
    next = setup;
    await page.waitForURL("https://waitron.local/box-screen", { timeout: 8500 });
    await page.getByRole("button", { name: "English" }).click();
    expect(await page.locator("main").innerText()).toContain("Connect this box to the network");
    next = waiting;
    await page.waitForURL("https://waitron.local/", { timeout: 8500 });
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
}, 120_000);

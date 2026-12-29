import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { chromium } from "playwright";
import { expect, it, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { FRESH, refusedAtStart } from "./recovery-state.js";
import { recoveryApp } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";

vi.mock("@waitron/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/shared")>();
  const locales = [...actual.SUPPORTED_LOCALES, { code: "eu-ES", label: "Euskara" }];
  return {
    ...actual,
    SUPPORTED_LOCALES: locales,
    isSupportedLocale: (tag: string) => locales.some(({ code }) => code === tag),
  };
});

it("switches the Move refusal and the recorded folder without replaying either submission", async () => {
  const choose = vi
    .fn()
    .mockRejectedValueOnce(new AppError("setup.owner_required", {}))
    .mockResolvedValue({
      choice: "move",
      setAside: { state: "records/set-aside/s1/state", venue: "records/set-aside/s1/venue" },
    });
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: refusedAtStart(FRESH, "setup.start_again_files_found", new Date()),
    refusedAtStart: true,
    logDir: "/nonexistent",
    onRetry: vi.fn(),
    startAgain: {
      roots: { stateDir: "/box/state", venueDir: "/box/venue" },
      environmentKeys: {},
      onFinished: vi.fn(),
      choose,
      survey: {
        kind: "choice",
        attemptId: "attempt",
        frozenDigest: "frozen",
        markerSha256: "marker",
        digest: "d".repeat(64),
        units: [
          {
            root: "venue",
            path: "venue.db",
            why: "not-created",
            pieces: ["venue.db"],
            entries: [{ path: "venue.db", type: "file", ino: "1", size: "10", mtimeNs: "1" }],
          },
        ],
      },
    },
  });
  await using browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(2000);
  const posts: string[] = [];
  await page.route("https://box.example/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") posts.push(new URL(req.url()).searchParams.get("box-language")!);
    const socket = new TLSSocket(new Socket());
    try {
      const res = await app.request(
        req.url(),
        { method: req.method(), headers: req.headers(), body: req.postData() },
        { incoming: { socket } },
      );
      await route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: await res.text(),
      });
    } finally {
      socket.destroy();
    }
  });
  await page.goto("https://box.example/?box-language=ca-ES");
  const move = page.locator('input[value="move"]');
  await move.check();
  const submit = async () => {
    await page.locator("#start-again-password").fill("pw");
    await page.locator('form[action^="/recovery-api/start-again"] button[type="submit"]').click();
  };
  await submit();
  for (const moved of [false, true]) {
    if (moved) await submit();
    let initial = true;
    for (const tag of moved
      ? (["ca-ES-valencia", "gl-ES", "eu-ES", "en-GB", "ca-ES"] as const)
      : ([
          "ca-ES",
          "ca-ES-valencia",
          "es-ES",
          "gl-ES",
          "eu-ES",
          "ca-ES",
          "ca-ES-valencia",
        ] as const)) {
      const button = page.locator('button[lang="' + tag + '"]');
      if (!initial) {
        await page.locator(".box-languages summary").click();
        await button.click();
      }
      initial = false;
      expect(await page.locator("html").getAttribute("lang")).toBe(tag);
      expect(await button.getAttribute("aria-pressed")).toBe("true");
      if (tag === "eu-ES")
        expect(await page.locator(".box-languages").getAttribute("aria-label")).toBe("Hizkuntza");
      const language = tag;
      const heading = moved
        ? RECOVERY_PAGE_WORDS[language].heading
        : START_FAILURE_CAUSE_WORDS[language].again;
      expect(await page.title()).toBe(heading);
      expect(await page.locator("h1").innerText()).toBe(heading);
      const words = START_AGAIN_PAGE_WORDS[language];
      expect(
        await page
          .getByText(moved ? words.moved("state/records/set-aside/s1") : words.wrongPassword, {
            exact: true,
          })
          .isVisible(),
      ).toBe(true);
      if (!moved) expect(await move.isChecked()).toBe(true);
    }
    expect(posts).toEqual(moved ? ["ca-ES", "ca-ES-valencia"] : ["ca-ES"]);
  }
});

it("offers Basque on the box before setup in the six-language preview", async () => {
  const { Hono } = await import("hono");
  const { mountBoxScreen } = await import("./box-screen-page.js");
  const { BOX_SCREEN } = await import("./i18n/box-screen-page.js");
  const app = new Hono();
  mountBoxScreen(
    app,
    { stateDir: "." },
    () => true,
    () => [],
    () => "not-asked",
    { read: async () => null },
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(await (await app.request("/box-screen")).text());
    expect(await page.getByRole("button").count()).toBe(6);
    await page.locator('button[lang="eu-ES"]').click();
    expect(await page.locator("h1").innerText()).toBe(BOX_SCREEN["eu-ES"].offline);
    expect(await page.locator("nav").getAttribute("aria-label")).toBe("Hizkuntza");
  } finally {
    await browser.close();
  }
});

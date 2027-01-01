import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { pressOnBox } from "../testing/phone-press.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import {
  KEY,
  LOST,
  TAKEN,
  boxStatus,
  button,
  packApi,
  press,
  shownKey,
} from "./go-live-pack.test-support.js";
import "./go-live-pack.js";

registerIcons(DASHBOARD_ICONS);
beforeEach(() => {
  setLocale("en-GB");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.spyOn(window, "open").mockReturnValue(window);
  vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
});
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("en-GB");
});

type Api = ReturnType<typeof packApi>;

async function open(opened: "live" | "again" = "live", api: Api = packApi()) {
  const { el } = await mountWidget<GoLivePack>("dashboard-go-live-pack", {
    api,
    name: "Casa Delgado S.L.",
    opened,
  });
  const done = vi.fn();
  el.addEventListener("go-live-done", done);
  return { el, api, done };
}
async function shown(api?: Api) {
  const page = await open("live", api);
  await press(page.el, "make-pack");
  await expect.poll(() => shownKey(page.el)?.textContent).toBe(KEY);
  expect(page.el.shadowRoot!.querySelector("ol.progress")).toBeNull();
  return page;
}
const words = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ").trim();
const heading = (el: Element) => el.shadowRoot!.querySelector("h1")!;
/** The heading's texts, each as the range it is drawn in. */
function newsLines(el: Element) {
  const walk = document.createTreeWalker(heading(el), NodeFilter.SHOW_TEXT);
  const lines: Range[] = [];
  while (walk.nextNode()) {
    if (!walk.currentNode.textContent!.trim()) continue;
    const line = document.createRange();
    line.selectNodeContents(walk.currentNode);
    lines.push(line);
  }
  return lines;
}
const refusal = (el: Element) => el.shadowRoot!.querySelector("wt-form-actions")!.error;

const LIVE = "Casa Delgado S.L. is live Next: recovery pack";

it("says the restaurant is live, with one way on, and sends the box's own screen to the phone", async () => {
  const { el, api } = await open();
  expect(words(el)).toBe(LIVE);
  expect(el.shadowRoot!.activeElement).toBe(heading(el));
  pressOnBox(button(el, "make-pack")!);
  expect(api.makeRecoveryPack).not.toHaveBeenCalled();
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "says it in one heading, the name on its own line and the mode's name never split, in %s",
  async (locale) => {
    setLocale(locale);
    const { el } = await open();
    expect(el.shadowRoot!.querySelectorAll("h1")).toHaveLength(1);
    expect(heading(el).textContent!.replace(/\s+/g, " ").trim()).toBe(
      fill("go_live.is_live", { name: "Casa Delgado S.L." }),
    );
    const [name, rest] = newsLines(el);
    expect(name!.toString()).toBe("Casa Delgado S.L.");
    if (locale !== "en-GB")
      expect(rest!.toString()).toContain(t("mode.live").replace(" ", "\u00a0"));
    expect(rest!.getBoundingClientRect().top).toBeGreaterThan(name!.getBoundingClientRect().top);
    expect(rest!.getBoundingClientRect().left).toBe(name!.getBoundingClientRect().left);
  },
);

it.each([
  ["on a phone", 390, 844, 42, false],
  ["on a wide screen", 1280, 800, 64, false],
  ["beside the news on a phone held sideways", 844, 390, 42, true],
])("draws the large tick %s", async (_case, width, height, letters, beside) => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  try {
    const { el } = await open();
    const mark = el.shadowRoot!.querySelector(".large-success-mark")!;
    const disc = mark.getBoundingClientRect();
    const tick = mark.querySelector("wt-icon")!.getBoundingClientRect();
    const news = heading(el).getBoundingClientRect();
    expect(getComputedStyle(heading(el)).fontSize).toBe(`${letters}px`);
    expect([disc.width, disc.height]).toEqual([letters * 1.5, letters * 1.5]);
    expect(tick.width).toBeCloseTo(letters * 0.9, 1);
    expect(tick.height).toBeCloseTo(letters * 0.9, 1);
    if (beside) {
      expect(news.left).toBeCloseTo(disc.right + 16, 1);
      expect(news.top).toBeCloseTo(disc.top, 1);
    } else expect(news.top).toBeCloseTo(disc.bottom + 16, 1);
    const next = el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect();
    expect(next.top).toBeCloseTo(news.bottom + 24, 1);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("makes one pack when Next is pressed twice, and shows it", async () => {
  const api = packApi();
  const { el } = await open("live", api);
  const next = button(el, "make-pack")!;
  next.click();
  next.click();
  expect(api.makeRecoveryPack.mock.calls).toEqual([
    [{ locale: "en", newMasterKey: true, pendingOnly: true }],
  ]);
  await expect.poll(() => shownKey(el)?.textContent).toBe(KEY);
  expect(api.markRecoveryPackReceived.mock.calls).toEqual([[4, KEY, expect.any(AbortSignal)]]);
  expect(words(el)).toBe(
    "Recovery pack You need this recovery pack to open your backups. Keep it somewhere safe, away from the box. If you have an earlier recovery pack, keep it: it opens your earlier backups. This recovery pack is shown only once.",
  );
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(heading(el));
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
});

it.each(["download", "print", "copy"])(
  "offers the Dashboard only after %s, which it reports",
  async (action) => {
    const { el, api, done } = await shown();
    expect(button(el, "to-dashboard")).toBeNull();
    expect(api.reportSetupPackUse).not.toHaveBeenCalled();
    await press(el, action);
    await expect.poll(() => button(el, "to-dashboard")?.variant).toBe("primary");
    expect(api.reportSetupPackUse).toHaveBeenCalledExactlyOnceWith(KEY);
    await press(el, "to-dashboard");
    expect(done).toHaveBeenCalledTimes(1);
  },
);

it("keeps a pack nobody could confirm, and reports its use once the box took it", async () => {
  const api = packApi();
  api.markRecoveryPackReceived.mockRejectedValue(LOST);
  api.getRecoveryPackStatus.mockRejectedValue(LOST);
  const { el } = await shown(api);
  expect(words(el)).toContain("This browser could not confirm it.");
  expect(button(el, "to-dashboard")).toBeNull();
  const message = () => el.shadowRoot!.querySelector("[data-test=not-known]");
  const first = message();
  let answer!: (error: unknown) => void;
  api.getRecoveryPackStatus.mockImplementationOnce(() => new Promise((_done, no) => (answer = no)));
  await press(el, "retry-pack");
  await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(2);
  expect(message()).toBe(first);
  answer(LOST);
  // Drawn anew with the answer, so it is announced again.
  await expect.poll(message).not.toBe(first);
  expect(message()).not.toBeNull();
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(heading(el));
  await press(el, "download");
  expect(button(el, "to-dashboard")!.variant).toBe("secondary");
  api.reportSetupPackUse.mockClear();
  api.markRecoveryPackReceived.mockResolvedValue(undefined);
  await press(el, "retry-pack");
  await expect.poll(() => words(el)).toContain("This recovery pack is shown only once.");
  expect(shownKey(el)?.textContent).toBe(KEY);
  expect(api.reportSetupPackUse).toHaveBeenCalledExactlyOnceWith(KEY);
  expect(button(el, "to-dashboard")!.variant).toBe("primary");
});

it.each(["makeRecoveryPack", "markRecoveryPackReceived"] as const)(
  "shows no key when a colleague was first, told by %s",
  async (call) => {
    const api = packApi();
    api[call].mockRejectedValue(TAKEN);
    const { el, done } = await open("live", api);
    await press(el, "make-pack");
    await expect
      .poll(() => refusal(el))
      .toBe("Someone has already downloaded, printed or copied a recovery pack.");
    expect(shownKey(el)).toBeUndefined();
    expect(button(el, "make-pack")).toBeNull();
    await press(el, "to-dashboard");
    expect(done).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ["takes away a key a colleague has replaced", false, undefined],
  ["keeps a key the box still uses", true, KEY],
])("%s when its use is not accepted", async (_case, current, left) => {
  const api = packApi();
  api.reportSetupPackUse.mockResolvedValue(false);
  api.getRecoveryPackStatus.mockResolvedValue(boxStatus(current));
  const { el } = await shown(api);
  await press(el, "download");
  await expect.poll(() => api.getRecoveryPackStatus.mock.calls.length).toBe(1);
  await expect.poll(() => shownKey(el)?.textContent).toBe(left);
  expect(refusal(el)).toBe(
    current ? "" : "Someone has already downloaded, printed or copied a recovery pack.",
  );
  expect(button(el, "to-dashboard")).not.toBeNull();
});

it.each([
  ["the box answers with no known cause", { code: "server.internal", status: 500 }, undefined],
  ["its answer is lost", LOST, undefined],
  ["the box did not take the key", undefined, LOST],
])("offers the Dashboard and another try when %s", async (_case, make, confirm) => {
  const api = packApi();
  if (make) api.makeRecoveryPack.mockRejectedValueOnce(make);
  if (confirm)
    api.markRecoveryPackReceived.mockRejectedValueOnce(confirm).mockRejectedValueOnce(confirm);
  const { el } = await open("again", api);
  expect(words(el)).toBe(LIVE);
  await press(el, "make-pack");
  expect(api.makeRecoveryPack).not.toHaveBeenCalled();
  expect(words(el)).toBe(
    "Recovery pack The recovery pack hasn't been downloaded, printed or copied. You need the recovery pack to open your backups on another box. If you have an earlier recovery pack, keep it: it opens your earlier backups. Download a new recovery pack",
  );
  await press(el, "make-pack");
  await expect.poll(() => refusal(el)).toBe("Request unsuccessful, please try again.");
  expect(shownKey(el)).toBeUndefined();
  expect(button(el, "to-dashboard")).toMatchObject({ variant: "secondary", slot: "cancel" });
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  await press(el, "make-pack");
  await expect.poll(() => button(el, "to-dashboard")?.variant).toBe("primary");
  expect(shownKey(el)?.textContent).toBe(KEY);
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  expect(api.reportSetupPackUse).toHaveBeenCalledExactlyOnceWith(KEY);
});

it("stays as it was when the sign-in is cancelled", async () => {
  const gate = createFreshSignInGate({ sessionGeneration: () => 1, prompt: async () => false });
  const request = gate.wrap(
    vi.fn().mockRejectedValue({ code: "management_session.proof_required", status: 401 }),
  );
  const api = packApi();
  api.makeRecoveryPack.mockImplementation((body) =>
    request("/api/backup/recovery-pack", "POST", body),
  );
  const { el } = await open("live", api);
  await press(el, "make-pack");
  await expect.poll(() => button(el, "make-pack")!.loading).toBe(false);
  expect(heading(el).textContent!.trim()).toBe("Casa Delgado S.L. is live");
  expect(refusal(el)).toBe("");
});

it("forgets the key when it leaves the page", async () => {
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  const { el } = await shown();
  const { parentNode } = el;
  el.remove();
  parentNode!.append(el);
  await el.updateComplete;
  expect(shownKey(el)).toBeUndefined();
  expect(button(el, "make-pack")).not.toBeNull();
  expect(revoked).toHaveBeenCalledTimes(1);
});

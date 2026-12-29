import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import type { MadeRecoveryPack } from "../api/backup-api.js";
import { setLocale, t } from "../i18n/t.js";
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
const refusal = (el: Element) => el.shadowRoot!.querySelector("wt-form-actions")!.error;

it("says the restaurant is live, with one way on", async () => {
  const { el, api } = await open();
  expect(heading(el).textContent!.trim()).toBe("Casa Delgado S.L. is live");
  const steps = [...el.shadowRoot!.querySelectorAll<HTMLElement>("ol.progress li")];
  expect(
    steps.map((row) => `${row.dataset.state} ${row.querySelector(".label")!.textContent}`),
  ).toEqual([
    "done Certificate checked",
    "done New invoice numbers ready",
    "done Live restaurant set up",
    "done Box restarted",
  ]);
  expect(button(el, "make-pack")!.textContent!.trim()).toBe("Next: recovery pack");
  expect(el.shadowRoot!.activeElement).toBe(heading(el));
  expect(api.makeRecoveryPack).not.toHaveBeenCalled();
});

it("says so in Spanish", async () => {
  setLocale("es-ES");
  const { el } = await open("again");
  expect(words(el)).toBe(
    [
      "master_key_shown.heading",
      "go_live.pack_unsaved",
      "master_key_shown.earlier",
      "todo.pack_action",
    ]
      .map((key) => t(key as Parameters<typeof t>[0]))
      .join(" "),
  );
});

it("makes one pack when Next is pressed twice, and shows it", async () => {
  const api = packApi();
  let answer!: (made: MadeRecoveryPack) => void;
  const made = await api.makeRecoveryPack({});
  api.makeRecoveryPack.mockClear();
  api.makeRecoveryPack.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { el } = await open("live", api);
  const next = button(el, "make-pack")!;
  next.click();
  next.click();
  expect(api.makeRecoveryPack.mock.calls).toEqual([
    [{ locale: "en", newMasterKey: true, pendingOnly: true }],
  ]);
  answer(made);
  await expect.poll(() => shownKey(el)?.textContent).toBe(KEY);
  expect(api.markRecoveryPackReceived).toHaveBeenCalledExactlyOnceWith(
    4,
    KEY,
    expect.any(AbortSignal),
  );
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

it("makes a new pack when the page is opened again", async () => {
  const { el } = await open("again");
  expect(words(el)).toBe(
    "Recovery pack The recovery pack has not been downloaded, printed or copied. You need it to open your backups. If you have an earlier recovery pack, keep it: it opens your earlier backups. Download a new recovery pack",
  );
  await press(el, "make-pack");
  await expect.poll(() => shownKey(el)?.textContent).toBe(KEY);
});

it("shows the pack when the confirmation's answer is lost but the box took it", async () => {
  const api = packApi();
  api.markRecoveryPackReceived.mockRejectedValue(LOST);
  api.getRecoveryPackStatus.mockResolvedValue(boxStatus(true));
  const { el } = await shown(api);
  expect(words(el)).toContain("This recovery pack is shown only once.");
});

it("keeps a pack nobody could confirm, and reports its use once the box took it", async () => {
  const api = packApi();
  api.markRecoveryPackReceived.mockRejectedValue(LOST);
  api.getRecoveryPackStatus.mockRejectedValue(LOST);
  const { el } = await shown(api);
  expect(words(el)).toContain("This browser could not confirm it.");
  expect(button(el, "to-dashboard")).toBeNull();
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
  await press(el, "make-pack");
  await expect.poll(() => refusal(el)).toBe("Request unsuccessful, please try again.");
  expect(shownKey(el)).toBeUndefined();
  expect(button(el, "to-dashboard")).toMatchObject({ variant: "secondary", slot: "cancel" });
  await press(el, "make-pack");
  await expect.poll(() => shownKey(el)?.textContent).toBe(KEY);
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
  expect(api.makeRecoveryPack).toHaveBeenCalledTimes(1);
  expect(heading(el).textContent!.trim()).toBe("Casa Delgado S.L. is live");
  expect(button(el, "make-pack")!.textContent!.trim()).toBe("Next: recovery pack");
  expect(refusal(el)).toBe("");
});

it.each(["leaves the page", "is given another api"])("forgets the key when it %s", async (how) => {
  const revoked = vi.spyOn(URL, "revokeObjectURL");
  const { el } = await shown();
  const { parentNode } = el;
  if (how === "leaves the page") {
    el.remove();
    parentNode!.append(el);
  } else el.api = packApi();
  await el.updateComplete;
  expect(shownKey(el)).toBeUndefined();
  expect(button(el, "make-pack")).not.toBeNull();
  expect(revoked).toHaveBeenCalledTimes(1);
});

it("drops an answer that arrives after it left the page", async () => {
  const api = packApi();
  const made = await api.makeRecoveryPack({});
  let answer!: (made: MadeRecoveryPack) => void;
  api.makeRecoveryPack.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { el } = await open("live", api);
  await press(el, "make-pack");
  el.remove();
  answer(made);
  await new Promise((resolve) => setTimeout(resolve));
  expect(api.markRecoveryPackReceived).not.toHaveBeenCalled();
});

it("sends the box's own screen to the phone", async () => {
  const { el, api } = await open();
  pressOnBox(button(el, "make-pack")!);
  expect(api.makeRecoveryPack).not.toHaveBeenCalled();
});

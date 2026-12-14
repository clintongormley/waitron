import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  textRects,
} from "./test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { en, es } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import { clockDateTime, setLocale } from "../i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import "./box-time-dialog.js";
import type { BoxTimeApi, TillBoxTimeDialog } from "./box-time-dialog.js";

const TILL_AT = Date.UTC(2026, 9, 31, 16, 45);
const BOX_AGREES = new Date(TILL_AT - 20_000).toISOString();
const BOX_BEHIND = new Date(Date.UTC(2001, 0, 2, 3, 4)).toISOString();
const ADMIN = { personId: "p-admin", displayName: "Alex Admin" };

let challenges = 0;

function fakeApi(
  boxAt: string,
  confirm: BoxTimeApi["boxClockConfirm"] = okConfirm(),
  { keepOffered = false }: { keepOffered?: boolean } = {},
) {
  challenges = 0;
  return {
    boxClockChallenge: vi.fn<BoxTimeApi["boxClockChallenge"]>(() =>
      Promise.resolve({
        challengeId: `c${++challenges}`,
        boxAt,
        ...(keepOffered ? { keepOffered: true as const } : {}),
      }),
    ),
    boxClockConfirm: vi.fn(confirm),
    listApprovers: vi.fn<BoxTimeApi["listApprovers"]>(() => Promise.resolve([ADMIN])),
  };
}

function okConfirm(stepMs = 0): BoxTimeApi["boxClockConfirm"] {
  return () =>
    Promise.resolve({
      confirmationId: "k1",
      stepMs,
      confirmedAt: new Date(TILL_AT).toISOString(),
    });
}

const refusing =
  (refusal: Record<string, unknown>): BoxTimeApi["boxClockConfirm"] =>
  () =>
    Promise.reject(refusal);

const flat = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/[ \t\n\r]+/g, " ").trim();
const root = (el: TillBoxTimeDialog) =>
  el.shadowRoot!.querySelector("wt-box-time-dialog")!.shadowRoot!;
const words = (el: TillBoxTimeDialog) => flat(root(el).querySelector("[data-box-time-words]"));
const shownError = (el: TillBoxTimeDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")?.error ?? "";
const control = (el: TillBoxTimeDialog, name: string) =>
  root(el).querySelector<HTMLElement & { disabled: boolean }>(`[data-box-time="${name}"]`);
const controls = (el: TillBoxTimeDialog) =>
  [...root(el).querySelectorAll<HTMLElement>("wt-form-actions wt-button")].map(
    (button) => button.dataset.boxTime!,
  );

async function settle(el: TillBoxTimeDialog): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

async function open(api: ReturnType<typeof fakeApi>): Promise<TillBoxTimeDialog> {
  const { el } = await mountWidget<TillBoxTimeDialog>("till-box-time-dialog", { api });
  await settle(el);
  return el;
}

async function press(el: TillBoxTimeDialog, name: string): Promise<void> {
  await userEvent.click(control(el, name)!);
  await settle(el);
}

async function clickBackdrop(el: TillBoxTimeDialog): Promise<void> {
  const outside = document.createElement("span");
  outside.style.cssText = "position:fixed;top:4px;left:4px;width:8px;height:8px";
  el.parentElement!.append(outside);
  await userEvent.click(outside, { force: true });
  outside.remove();
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(TILL_AT);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
});

describe("till-box-time-dialog", () => {
  it("shows both clocks when this till differs, and asks which is correct", async () => {
    const el = await open(fakeApi(BOX_BEHIND));
    expect(words(el)).toBe(
      [
        "It is very important that the time on the box is correct.",
        "The box's clock says the current date and time is:",
        clockDateTime(Date.parse(BOX_BEHIND)),
        "This device's clock says the current date and time is:",
        clockDateTime(TILL_AT),
        "Which is correct:",
      ].join(" "),
    );
    expect(controls(el)).toEqual(["close", "server", "device", "both-wrong"]);
    expect(controls(el).map((name) => flat(control(el, name)))).toEqual([
      "Close",
      "The box",
      "This device",
      "Both times are wrong",
    ]);
  });

  it("asks whether the time is correct when this till agrees", async () => {
    const el = await open(fakeApi(BOX_AGREES));
    expect(words(el)).toBe(
      [
        "It is very important that the time on the box is correct.",
        "The box's clock says the current date and time is:",
        clockDateTime(Date.parse(BOX_AGREES)),
        "This device's clock says the current date and time is:",
        clockDateTime(TILL_AT),
        "Is this time correct:",
      ].join(" "),
    );
    expect(controls(el)).toEqual(["close", "no", "yes"]);
    expect(controls(el).map((name) => flat(control(el, name)))).toEqual(["Close", "No", "Yes"]);
  });

  it.each([
    ["differs", BOX_BEHIND, "box_time.which_correct", ["close", "server", "device", "both_wrong"]],
    ["agrees", BOX_AGREES, "box_time.is_correct", ["close", "no", "yes"]],
  ] as const)(
    "words the question in Spanish when this till %s",
    async (_case, boxAt, question, labels) => {
      setLocale("es-ES");
      const el = await open(fakeApi(boxAt));
      expect(words(el)).toBe(
        [
          es["box_time.important"],
          es["box_time.server_says"],
          clockDateTime(Date.parse(boxAt)),
          es["box_time.device_says"],
          clockDateTime(TILL_AT),
          es[question],
        ].join(" "),
      );
      expect(controls(el).map((name) => flat(control(el, name)))).toEqual(
        labels.map((label) => es[`box_time.${label}`]),
      );
    },
  );

  it.each([
    [false, BOX_BEHIND],
    [false, BOX_AGREES],
    [true, BOX_BEHIND],
    [true, BOX_AGREES],
  ] as const)(
    "offers no Not now and says nothing beyond the two clocks and the question (waiting %s)",
    async (keepOffered, boxAt) => {
      for (const [locale, strings] of [
        ["en-GB", en],
        ["es-ES", es],
      ] as const) {
        setLocale(locale);
        const el = await open(fakeApi(boxAt, okConfirm(), { keepOffered }));
        expect(control(el, "not-now")).toBeNull();
        expect(words(el)).toBe(
          [
            strings["box_time.important"],
            strings["box_time.server_says"],
            clockDateTime(Date.parse(boxAt)),
            strings["box_time.device_says"],
            clockDateTime(TILL_AT),
            strings[boxAt === BOX_BEHIND ? "box_time.which_correct" : "box_time.is_correct"],
          ].join(" "),
        );
        cleanupWidgets();
      }
    },
  );

  it("takes a second challenge for the confirm and sends this till's own time", async () => {
    const api = fakeApi(BOX_BEHIND, okConfirm(800_000_000_000));
    const el = await open(api);
    const later = TILL_AT + 3_000;
    vi.mocked(Date.now).mockReturnValue(later);
    await press(el, "device");
    expect(api.boxClockChallenge).toHaveBeenCalledTimes(2);
    expect(api.boxClockConfirm.mock.calls).toEqual([[{ challengeId: "c2", deviceAt: later }]]);
    expect(words(el)).toBe(en["box_time.set_to"].replace("{after}", clockDateTime(TILL_AT)));
    expect(controls(el)).toEqual(["close"]);
  });

  it("says the time is confirmed when nothing was moved, and tells the till", async () => {
    const api = fakeApi(BOX_AGREES);
    const el = await open(api);
    let done = 0;
    el.addEventListener("box-time-done", () => done++);
    await press(el, "yes");
    expect(api.boxClockConfirm.mock.calls).toEqual([[{ challengeId: "c2", deviceAt: TILL_AT }]]);
    expect(words(el)).toBe(en["box_time.confirmed"]);
    expect(done).toBe(1);
  });

  it("keeps Yes and No disabled, Yes loading, while the confirm is out", async () => {
    let answer!: () => void;
    const api = fakeApi(BOX_AGREES, () => {
      return new Promise((resolve) => {
        answer = () => resolve({ confirmationId: "k1", stepMs: 0, confirmedAt: BOX_AGREES });
      });
    });
    const el = await open(api);
    await press(el, "yes");
    expect(control(el, "yes")!.disabled).toBe(true);
    expect(control(el, "no")!.disabled).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { loading: boolean }>('[data-box-time="yes"]')!.loading,
    ).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { loading: boolean }>('[data-box-time="no"]')!.loading,
    ).toBe(false);
    answer();
    await settle(el);
    expect(words(el)).toBe(en["box_time.confirmed"]);
  });

  it("sends one confirm when Yes is clicked twice before it redraws", async () => {
    const api = fakeApi(BOX_AGREES);
    const el = await open(api);
    control(el, "yes")!.click();
    control(el, "yes")!.click();
    await settle(el);
    expect(api.boxClockChallenge).toHaveBeenCalledTimes(2);
    expect(api.boxClockConfirm).toHaveBeenCalledOnce();
  });

  it.each(["Close", "backdrop"])(
    "dismisses the clock question via %s without confirming the time",
    async (via) => {
      const api = fakeApi(BOX_AGREES);
      const el = await open(api);
      const closed = new Promise((resolve) =>
        el.addEventListener("box-time-close", resolve, { once: true }),
      );
      if (via === "Close") await page.getByRole("button", { name: "Close" }).click();
      else await clickBackdrop(el);
      expect(root(el).querySelector("wt-dialog")!.open).toBe(false);
      await closed;
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
    },
  );

  it("keeps the dialog from closing while the confirm is out", async () => {
    let answer!: () => void;
    const api = fakeApi(BOX_AGREES, () => {
      return new Promise((resolve) => {
        answer = () => resolve({ confirmationId: "k1", stepMs: 0, confirmedAt: BOX_AGREES });
      });
    });
    const el = await open(api);
    const box = () => root(el).querySelector("wt-dialog")!;
    expect(box().dismissible).toBe(true);
    await press(el, "yes");
    expect(box().dismissible).toBe(false);
    await expect.element(page.getByRole("button", { name: "Close" })).toBeDisabled();
    await clickBackdrop(el);
    expect(box().open).toBe(true);
    answer();
    await settle(el);
    expect(box().dismissible).toBe(true);
  });

  it.each([
    [60_000, ["close", "no", "yes"]],
    [60_001, ["close", "server", "device", "both-wrong"]],
  ] as const)("treats a till %i ms from the box as asking %j", async (gap, buttons) => {
    const el = await open(fakeApi(new Date(TILL_AT - gap).toISOString()));
    expect(controls(el)).toEqual(buttons);
  });

  it.each([
    ["Both times are wrong", BOX_BEHIND, "both-wrong", false],
    ["Both times are wrong while the server waits", BOX_BEHIND, "both-wrong", true],
    ["No", BOX_AGREES, "no", false],
    ["No while the server waits", BOX_AGREES, "no", true],
    ["The server, when the server cannot keep its own time", BOX_BEHIND, "server", false],
  ] as const)(
    "sends nothing on %s, asks to correct this device, and closes on Close",
    async (_case, boxAt, name, keepOffered) => {
      const api = fakeApi(boxAt, okConfirm(), { keepOffered });
      const el = await open(api);
      let closed = 0;
      el.addEventListener("box-time-close", () => closed++);
      await press(el, name);
      expect(words(el)).toBe(
        [
          "It is very important that the time on the box is correct.",
          "The box's clock says the current date and time is:",
          clockDateTime(Date.parse(boxAt)),
          "This device's clock says the current date and time is:",
          clockDateTime(TILL_AT),
          "Please correct the time on this device and then reconnect to the box.",
        ].join(" "),
      );
      expect(controls(el)).toEqual(["close"]);
      await press(el, "close");
      expect(closed).toBe(1);
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
      expect(api.boxClockChallenge).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the Spanish clock correction open on a backdrop click", async () => {
    setLocale("es-ES");
    const el = await open(fakeApi(BOX_BEHIND));
    await press(el, "both-wrong");
    expect(words(el).endsWith(es["box_time.correct_device"])).toBe(true);
    expect(flat(control(el, "close"))).toBe(es["box_time.close"]);
    await clickBackdrop(el);
    expect(root(el).querySelector("wt-dialog")!.open).toBe(true);
  });

  const REFUSALS: [string, Record<string, unknown>, string, string[]][] = [
    [
      "not_stopped",
      { code: "clock.set_refused", reason: "not_stopped" },
      "box_time.refused.not_stopped",
      ["close"],
    ],
    [
      "not_start_up",
      { code: "clock.set_refused", reason: "not_start_up" },
      "box_time.refused.not_start_up",
      ["close", "admin"],
    ],
    [
      "synchronised",
      { code: "clock.set_refused", reason: "synchronised" },
      "box_time.refused.synchronised",
      ["close"],
    ],
    [
      "host_unavailable",
      { code: "clock.set_refused", reason: "host_unavailable" },
      "box_time.refused.host_unavailable",
      ["close"],
    ],
    [
      "stale",
      { code: "clock.set_refused", reason: "stale" },
      "box_time.refused.stale",
      ["close", "check-again"],
    ],
    [
      "a check that took too long",
      { code: "clock.check_expired" },
      "box_time.refused.check_expired",
      ["close", "check-again"],
    ],
    [
      "same_machine",
      { code: "clock.set_refused", reason: "same_machine" },
      "box_time.refused.same_machine",
      ["close"],
    ],
    [
      "a profile that no longer admits the person",
      { code: "device_profile.not_admitted" },
      "box_time.refused.not_admitted",
      ["close"],
    ],
    [
      "a set the host refused",
      { code: "clock.set_failed", reason: "refused" },
      "box_time.refused.set_failed_refused",
      ["close", "check-again"],
    ],
    [
      "a set the box could not verify",
      { code: "clock.set_failed", reason: "unverified" },
      "box_time.refused.set_failed_unverified",
      ["close", "check-again"],
    ],
    [
      "a keep refused while payments are stopped for the server's clock",
      { code: "clock.set_refused", reason: "stopped" },
      "box_time.refused.stopped",
      ["close", "check-again"],
    ],
    [
      "pending_step",
      { code: "clock.set_refused", reason: "pending_step" },
      "box_time.refused.pending_step",
      ["close", "check-again"],
    ],
    [
      "a reason this till does not know",
      { code: "clock.set_refused", reason: "agrees" },
      "box_time.refused.other",
      ["close", "check-again"],
    ],
    ["no answer", { code: "network" }, "box_time.refused.other", ["close", "check-again"]],
  ];

  it.each(REFUSALS)(
    "words a confirm refused for %s above its buttons",
    async (_case, refusal, key, buttons) => {
      const el = await open(fakeApi(BOX_BEHIND, refusing(refusal)));
      await press(el, "device");
      expect(shownError(el)).toBe(en[key as keyof typeof en]);
      expect(controls(el)).toEqual(buttons);
    },
  );

  it.each([
    [390, 844],
    [740, 360],
  ] as const)("at %i×%i shows a whole refusal below the heading", async (width, height) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(414, 896));
    setLocale("es-ES");
    const el = await open(
      fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "host_unavailable" })),
    );
    await press(el, "device");
    const dialog = root(el).querySelector("wt-dialog")!;
    const actions = root(el).querySelector<WtFormActions>("wt-form-actions")!;
    await expect.poll(() => formMessageOf(actions)).not.toBeNull();
    const line = (await formMessageOf(actions))!;
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.textContent!.trim()).toBe(shownError(el));
    const heading = dialog.shadowRoot!.querySelector(".heading-row")!;
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading.getBoundingClientRect().bottom,
    );
    expect(line.scrollHeight).toBeLessThanOrEqual(line.clientHeight);
    for (const button of actions.querySelectorAll("wt-button"))
      expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        button.getBoundingClientRect().top,
      );
  });

  it.each(REFUSALS)(
    "words a challenge refused for %s in Spanish too",
    async (_case, refusal, key) => {
      setLocale("es-ES");
      const api = fakeApi(BOX_BEHIND);
      api.boxClockChallenge.mockImplementation(() => Promise.reject(refusal));
      const el = await open(api);
      expect(shownError(el)).toBe(es[key as keyof typeof es]);
    },
  );

  it.each([
    ["ca-ES", "internet, pot ser que el servei"],
    ["ca-ES-valencia", "internet, pot ser que el servici"],
  ])(
    "describes automatic clock recovery when its service refuses in %s",
    async (locale, recovery) => {
      setLocale(locale);
      const el = await open(
        fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "host_unavailable" })),
      );
      await press(el, "device");
      expect(shownError(el)).toContain(recovery);
    },
  );

  it("words a till date the box cannot take with this till's own reading", async () => {
    const el = await open(
      fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "target_invalid" })),
    );
    await press(el, "device");
    expect(shownError(el)).toBe(
      en["box_time.refused.target_invalid"].replace("{till}", clockDateTime(TILL_AT)),
    );
    expect(controls(el)).toEqual(["close", "check-again"]);
  });

  it("asks for a new challenge on Check again and shows the question again", async () => {
    const api = fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "stale" }));
    const el = await open(api);
    await press(el, "device");
    await press(el, "check-again");
    expect(api.boxClockChallenge).toHaveBeenCalledTimes(3);
    expect(shownError(el)).toBe("");
    expect(controls(el)).toEqual(["close", "server", "device", "both-wrong"]);
  });

  it("closes on Close after a refusal", async () => {
    const el = await open(
      fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "synchronised" })),
    );
    let closed = 0;
    el.addEventListener("box-time-close", () => closed++);
    await press(el, "device");
    await press(el, "close");
    expect(closed).toBe(1);
  });

  describe("an administrator signing in here", () => {
    const pinDialog = (el: TillBoxTimeDialog) =>
      el.shadowRoot!.querySelector<HTMLElement & { error: string | null }>(
        "till-supervisor-override-dialog",
      );

    async function signIn(el: TillBoxTimeDialog, pin = "1234"): Promise<void> {
      const dialog = pinDialog(el)!;
      dialog.dispatchEvent(
        new CustomEvent("override-confirm", {
          detail: { personId: ADMIN.personId, pin },
          bubbles: true,
          composed: true,
        }),
      );
      await settle(el);
    }

    async function refusedNotStartUp(api: ReturnType<typeof fakeApi>) {
      api.boxClockChallenge.mockImplementationOnce(() =>
        Promise.reject({ code: "clock.set_refused", reason: "not_start_up" }),
      );
      const el = await open(api);
      await press(el, "admin");
      return el;
    }

    const override = { personId: ADMIN.personId, pin: "1234" };

    it("lists Manage boxes holders for the clock and shows both times before sending anything", async () => {
      const api = fakeApi(BOX_BEHIND, okConfirm(5_000));
      const el = await refusedNotStartUp(api);
      expect(api.listApprovers).toHaveBeenCalledWith("node.manage", {
        signal: expect.any(AbortSignal),
      });
      const dialog = pinDialog(el) as unknown as { authorizers: unknown };
      expect(dialog.authorizers).toEqual([ADMIN]);
      await signIn(el);
      expect(pinDialog(el)).toBeNull();
      expect(api.boxClockChallenge.mock.calls.at(-1)).toEqual([override]);
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
      expect(words(el)).toContain(clockDateTime(Date.parse(BOX_BEHIND)));
      expect(words(el)).toContain(clockDateTime(TILL_AT));
      expect(controls(el)).toEqual(["close", "server", "device", "both-wrong"]);
      await press(el, "device");
      expect(api.boxClockConfirm.mock.calls).toEqual([
        [{ challengeId: "c2", deviceAt: TILL_AT, override }],
      ]);
      expect(words(el)).toBe(en["box_time.set_to"].replace("{after}", clockDateTime(TILL_AT)));
    });

    it("gives up reading the Manage boxes holders at the time limit and says the time could not be checked", async () => {
      const api = fakeApi(BOX_BEHIND, okConfirm());
      api.listApprovers.mockImplementationOnce(
        (_permission, options) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      api.boxClockChallenge.mockImplementationOnce(() =>
        Promise.reject({ code: "clock.set_refused", reason: "not_start_up" }),
      );
      const el = await open(api);
      const notStartUp = shownError(el);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        control(el, "admin")!.click();
        await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
        await el.updateComplete;
        expect(api.listApprovers).toHaveBeenCalledOnce();
        expect(shownError(el)).toBe(notStartUp);

        await vi.advanceTimersByTimeAsync(1);
        await el.updateComplete;

        expect(shownError(el)).toBe(en["box_time.refused.other"]);
        expect(controls(el)).toEqual(["close", "check-again"]);
        expect(pinDialog(el)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(["pin.invalid", "pin.throttled"] as const)(
      "returns %s to the same administrator's keypad",
      async (code) => {
        const api = fakeApi(BOX_BEHIND, refusing({ code, retryAfterSeconds: 30 }));
        const el = await refusedNotStartUp(api);
        await signIn(el, "012345");
        await press(el, "device");
        const dialog = pinDialog(el);
        expect(dialog?.error).toMatchObject({ code, personId: ADMIN.personId });
        const root = dialog!.shadowRoot!;
        expect(root.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(6);
        expect(root.querySelector('.pin-line [role="alert"]')?.textContent).toBe(en[code]);
        if (code === "pin.throttled") {
          expect(root.querySelector(".pad-wrap[inert]")).not.toBeNull();
          expect(root.querySelector(".pin-line")?.textContent).toContain("30 s");
        } else {
          await signIn(el, "5678");
          expect(api.boxClockChallenge.mock.calls.at(-1)).toEqual([
            { personId: ADMIN.personId, pin: "5678" },
          ]);
          expect(words(el)).toContain(clockDateTime(Date.parse(BOX_BEHIND)));
          expect(api.boxClockConfirm).toHaveBeenCalledOnce();
        }
      },
    );

    it.each([["authorization.not_permitted", en["box_time.admin_refused.not_permitted"]]])(
      "shows a PIN refused at the confirm (%s) and offers the sign-in again",
      async (code, text) => {
        const api = fakeApi(BOX_BEHIND, refusing({ code }));
        const el = await refusedNotStartUp(api);
        await signIn(el);
        await press(el, "device");
        expect(shownError(el)).toBe(text);
        expect(controls(el)).toEqual(["close", "admin"]);
        await press(el, "admin");
        await signIn(el, "5678");
        expect(api.boxClockChallenge.mock.calls.at(-1)).toEqual([
          { personId: ADMIN.personId, pin: "5678" },
        ]);
      },
    );

    it("cancelling a wrong PIN does not restore an earlier permission refusal", async () => {
      const api = fakeApi(BOX_BEHIND, refusing({ code: "pin.invalid" }));
      api.boxClockConfirm.mockRejectedValueOnce({ code: "authorization.not_permitted" });
      const el = await refusedNotStartUp(api);
      await signIn(el);
      await press(el, "device");
      expect(shownError(el)).toBe(en["box_time.admin_refused.not_permitted"]);
      await press(el, "admin");
      await signIn(el, "5678");
      await press(el, "device");
      pinDialog(el)!.dispatchEvent(new CustomEvent("override-cancel"));
      await settle(el);
      expect(shownError(el)).toBe(en["box_time.refused.not_start_up"]);
    });

    it("takes one sign-in when the PIN pad answers twice", async () => {
      const api = fakeApi(BOX_BEHIND);
      const el = await refusedNotStartUp(api);
      const pad = pinDialog(el)!;
      for (const pin of ["1234", "1234"])
        pad.dispatchEvent(
          new CustomEvent("override-confirm", {
            detail: { personId: ADMIN.personId, pin },
            bubbles: true,
            composed: true,
          }),
        );
      await settle(el);
      expect(api.boxClockChallenge).toHaveBeenCalledTimes(2);
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
    });

    it("carries the administrator's PIN on Check again", async () => {
      const api = fakeApi(BOX_BEHIND, refusing({ code: "clock.set_refused", reason: "stale" }));
      const el = await refusedNotStartUp(api);
      await signIn(el);
      await press(el, "device");
      await press(el, "check-again");
      expect(api.boxClockChallenge.mock.calls.at(-1)).toEqual([override]);
    });

    it("goes back to the refusal when the sign-in is cancelled", async () => {
      const api = fakeApi(BOX_BEHIND);
      const el = await refusedNotStartUp(api);
      pinDialog(el)!.dispatchEvent(
        new CustomEvent("override-cancel", { bubbles: true, composed: true }),
      );
      await settle(el);
      expect(pinDialog(el)).toBeNull();
      expect(shownError(el)).toBe(en["box_time.refused.not_start_up"]);
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
    });
  });
  it("words an administrator's refused PIN as sentences naming no next step, in English and Spanish", () => {
    const keys = ["box_time.admin_refused.not_permitted"] as const;
    for (const words of [en, es])
      for (const key of keys) {
        expect(words[key], key).toMatch(/\.$/);
        expect(words[key], key).not.toMatch(/try again|int\u00e9ntalo|vuelve a intentarlo/i);
        expect(words[key], key).not.toMatch(/Choose someone|Elige a alguien/);
      }
  });

  it("promises no confirm after host_unavailable, which only a till that differs meets", () => {
    expect(en["box_time.refused.host_unavailable"]).not.toMatch(/confirm/i);
    expect(es["box_time.refused.host_unavailable"]).not.toMatch(/confirm/i);
  });

  it.each([
    ["es", true, 360],
    ["es", true, 390],
    ["es", false, 390],
    ["en", true, 390],
    ["en", false, 390],
  ] as const)(
    "fits each clock button on one line at phone width (%s, differs %s, %ipx)",
    async (language, differs, width) => {
      setLocale(language);
      const font = await loadPhoneFont();
      await page.viewport(width, 844);
      try {
        const el = await open(fakeApi(differs ? BOX_BEHIND : BOX_AGREES));
        el.style.setProperty("--wt-font-family", PHONE_FONT);
        const actions = root(el).querySelector("wt-form-actions")!.getBoundingClientRect();
        const names = differs
          ? ["close", "server", "device", "both-wrong"]
          : ["close", "no", "yes"];
        for (const name of names) {
          const button = control(el, name)!;
          const label = `${name}: ${flat(button)}`;
          const lines = new Set(textRects(button).map((rect) => Math.round(rect.top)));
          expect(lines.size, label).toBe(1);
          const bounds = button.getBoundingClientRect();
          expect(bounds.left, label).toBeGreaterThanOrEqual(actions.left);
          expect(bounds.right, label).toBeLessThanOrEqual(actions.right);
        }
      } finally {
        document.fonts.delete(font);
        await page.viewport(1280, 900);
      }
    },
  );
});

describe("till-box-time-dialog while the server waits for its time to be confirmed", () => {
  const waiting = (boxAt: string, confirm?: BoxTimeApi["boxClockConfirm"]) =>
    fakeApi(boxAt, confirm, { keepOffered: true });

  it("asks the same question when they differ", async () => {
    const el = await open(waiting(BOX_BEHIND));
    expect(controls(el)).toEqual(["close", "server", "device", "both-wrong"]);
    expect(words(el)).toMatch(/Which is correct:$/);
  });

  it("keeps the server's time on The server, with a fresh challenge, every choice disabled while it is out", async () => {
    let answer!: () => void;
    const api = waiting(BOX_BEHIND, () => {
      return new Promise((resolve) => {
        answer = () => resolve({ confirmationId: null, stepMs: 0, confirmedAt: BOX_BEHIND });
      });
    });
    const el = await open(api);
    let done = 0;
    el.addEventListener("box-time-done", () => done++);
    await press(el, "server");
    expect(control(el, "server")!.disabled).toBe(true);
    expect(control(el, "device")!.disabled).toBe(true);
    expect(control(el, "both-wrong")!.disabled).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { loading: boolean }>('[data-box-time="server"]')!
        .loading,
    ).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { loading: boolean }>('[data-box-time="device"]')!
        .loading,
    ).toBe(false);
    answer();
    await settle(el);
    expect(api.boxClockConfirm.mock.calls).toEqual([
      [{ challengeId: "c2", deviceAt: TILL_AT, keep: true }],
    ]);
    expect(words(el)).toBe(en["box_time.confirmed"]);
    expect(done).toBe(1);
  });

  it("keeps nothing, and says the server's clock changed, when the fresh time is two days off the one shown", async () => {
    const api = waiting(BOX_BEHIND);
    const el = await open(api);
    const moved = new Date(Date.parse(BOX_BEHIND) + 2 * 24 * 60 * 60_000).toISOString();
    api.boxClockChallenge.mockResolvedValue({ challengeId: "c2", boxAt: moved, keepOffered: true });
    await press(el, "server");
    expect(api.boxClockConfirm).not.toHaveBeenCalled();
    expect(shownError(el)).toBe(en["box_time.refused.moved"]);
    expect(controls(el)).toEqual(["close", "check-again"]);
    await press(el, "check-again");
    expect(words(el)).toContain(clockDateTime(Date.parse(moved)));
  });

  describe("pressed ten minutes after the time was shown", () => {
    const LATER_MS = 10 * 60_000;
    const keepPressedLater = async (freshAt: number) => {
      let steady = 5_000;
      vi.spyOn(performance, "now").mockImplementation(() => steady);
      const api = waiting(BOX_BEHIND);
      const el = await open(api);
      steady += LATER_MS;
      api.boxClockChallenge.mockResolvedValue({
        challengeId: "c2",
        boxAt: new Date(freshAt).toISOString(),
        keepOffered: true,
      });
      await press(el, "server");
      return { api, el };
    };

    it("keeps the server's time when the server's clock ran on by those ten minutes", async () => {
      const { api } = await keepPressedLater(Date.parse(BOX_BEHIND) + LATER_MS);
      expect(api.boxClockConfirm.mock.calls).toEqual([
        [{ challengeId: "c2", deviceAt: TILL_AT, keep: true }],
      ]);
    });

    it("keeps nothing when the server's clock still reads the time shown", async () => {
      const { api, el } = await keepPressedLater(Date.parse(BOX_BEHIND));
      expect(api.boxClockConfirm).not.toHaveBeenCalled();
      expect(shownError(el)).toBe(en["box_time.refused.moved"]);
    });
  });

  it("keeps the server's time when the fresh time is 30 seconds off the one shown, inside the minute shown", async () => {
    const api = waiting(BOX_BEHIND);
    const el = await open(api);
    api.boxClockChallenge.mockResolvedValue({
      challengeId: "c2",
      boxAt: new Date(Date.parse(BOX_BEHIND) + 30_000).toISOString(),
      keepOffered: true,
    });
    await press(el, "server");
    expect(api.boxClockConfirm.mock.calls).toEqual([
      [{ challengeId: "c2", deviceAt: TILL_AT, keep: true }],
    ]);
  });

  it("keeps nothing when the fresh time is a minute and a second off the one shown", async () => {
    const api = waiting(BOX_BEHIND);
    const el = await open(api);
    api.boxClockChallenge.mockResolvedValue({
      challengeId: "c2",
      boxAt: new Date(Date.parse(BOX_BEHIND) + 61_000).toISOString(),
      keepOffered: true,
    });
    await press(el, "server");
    expect(api.boxClockConfirm).not.toHaveBeenCalled();
    expect(shownError(el)).toBe(en["box_time.refused.moved"]);
  });

  it("sends this till's time, without keep, on This device", async () => {
    const api = waiting(BOX_BEHIND, okConfirm(800_000_000_000));
    const el = await open(api);
    await press(el, "device");
    expect(api.boxClockConfirm.mock.calls).toEqual([[{ challengeId: "c2", deviceAt: TILL_AT }]]);
  });

  it("confirms the time, without keep, on Yes when this till agrees", async () => {
    const api = waiting(BOX_AGREES);
    const el = await open(api);
    expect(controls(el)).toEqual(["close", "no", "yes"]);
    await press(el, "yes");
    expect(api.boxClockConfirm.mock.calls).toEqual([[{ challengeId: "c2", deviceAt: TILL_AT }]]);
  });
});

describe("request-device refusal recovery", () => {
  for (const phase of ["challenge", "confirm"] as const) {
    it.each(["en-GB", "es-ES"] as const)(
      `shows the device instruction after ${phase} in %s`,
      async (locale) => {
        setLocale(locale);
        const api = fakeApi(BOX_AGREES, refusing({ code: "device.unauthorized" }));
        if (phase === "challenge")
          api.boxClockChallenge.mockRejectedValue({ code: "device.unauthorized" });
        const el = await open(api);
        if (phase === "confirm") await press(el, "yes");
        expect(shownError(el)).toContain(codeMessage("device.unauthorized", locale));
        expect(controls(el)).not.toContain("check-again");
      },
    );
  }
});

import { afterEach, expect, it, vi } from "vitest";
import { codeMessage } from "../i18n/codes.js";
import { page } from "vitest/browser";
import { chooseTheme, THEME_STORAGE_KEY, type WtThemeChooser } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { expectChooserFaces, cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { TillEnrolScreen } from "./till-enrol-screen.js";
import type { TillApi } from "../api/client.js";
import { spanishLocaleLabel } from "../../test/i18n/till-app-text.js";

type JoinVerbs =
  "join" | "withdrawJoin" | "joinStatus" | "pairingWindow" | "getLocales" | "getDeviceIdentity";
function stubApi(overrides: Partial<Record<JoinVerbs, unknown>> = {}): TillApi {
  return {
    join: vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" }),
    joinStatus: vi.fn().mockResolvedValue({ status: "pending" }),
    pairingWindow: vi.fn().mockResolvedValue({ open: false }),
    getLocales: vi.fn().mockResolvedValue({ locales: [] }),
    ...overrides,
  } as unknown as TillApi;
}

/** Lets a pending API promise settle and the element re-render (a `setTimeout(0)` macrotask drains the
 * microtask queue first). */
async function flush(el: TillEnrolScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function flushFake(el: TillEnrolScreen): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await el.updateComplete;
}

function query(el: TillEnrolScreen, selector: string): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(selector);
}

function bottomMessage(el: TillEnrolScreen): string {
  return query(el, "[data-error]")?.textContent?.trim() ?? "";
}

function submitButton(el: TillEnrolScreen): HTMLElement & { disabled: boolean } {
  return query(el, "[data-submit]") as HTMLElement & { disabled: boolean };
}

function typeName(el: TillEnrolScreen, value: string): void {
  const input = query(el, "[data-name]") as HTMLElement & { value: string };
  input.value = value;
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

async function knock(el: TillEnrolScreen, name = "Front counter"): Promise<void> {
  typeName(el, name);
  await el.updateComplete;
  query(el, "[data-submit]")!.click();
  await flush(el);
}

afterEach(cleanupWidgets);

it("registers as a custom element", () => {
  expect(customElements.get("till-enrol-screen")).toBe(TillEnrolScreen);
});

it("shows a plain Devices path before asking and names the device beside the pairing number", async () => {
  const previousLocale = currentLocale();
  setLocale("en-GB");
  try {
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
    await flush(el);
    const guidance = () => query(el, "[data-approval-guide]") as HTMLAnchorElement | null;
    expect(query(el, ".hint")?.textContent?.trim().replace(/\s+/g, " ")).toBe(
      "A manager pairs it from the dashboard, under Hardware → Devices.",
    );
    expect(query(el, "strong")?.textContent).toBe("Hardware → Devices");
    expect(guidance()).toBeNull();
    await knock(el);
    expect(query(el, ".device-name")?.textContent).toBe("Front counter");
    expect(query(el, "h1")?.textContent?.trim()).toBe("Waiting to be paired");
    expect(query(el, ".hint")?.textContent).toContain("press Pair next to Front counter");
    expect(query(el, "[data-number]")?.textContent?.trim()).toBe("47");
    expect(guidance()).toBeNull();
    expect(query(el, "[data-start-over]")?.textContent?.trim()).toBe("Start over");
  } finally {
    setLocale(previousLocale);
  }
});

it("centres the enrolment form and gives Ask to pair its full width", async () => {
  const { el, host } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi(),
  });
  host.style.width = "800px";
  await flush(el);
  const screen = el.shadowRoot!.querySelector<HTMLElement>(".screen")!;
  const screenBounds = screen.getBoundingClientRect();
  const hostBounds = host.getBoundingClientRect();
  const heading = query(el, "h1")!;
  const field = query(el, "[data-name]")!.getBoundingClientRect();
  const button = submitButton(el).shadowRoot!.querySelector("button")!.getBoundingClientRect();
  expect(getComputedStyle(heading).fontSize).toBe("22px");
  expect(button.x).toBe(field.x);
  expect(button.width).toBe(field.width);
  expect(button.height).toBe(52);
  expect(screenBounds.left - hostBounds.left).toBeCloseTo(hostBounds.right - screenBounds.right, 0);
});

it("asks only for a name — no key field, no profile picker, no binding picker", async () => {
  const getLocales = vi.fn().mockResolvedValue({ locales: [] });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ getLocales }),
  });
  await flush(el);
  expect(query(el, "[data-name]")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll("wt-input")).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("select")).toBeNull();
  expect(query(el, "[data-number]")).toBeNull();
  const name = query(el, "[data-name]")!;
  const native = name.shadowRoot!.querySelector("input")!;
  expect(native.name).toBe("device-name");
  expect(native.required).toBe(true);
  // The action remains available so an attempted empty submission can explain what is missing.
  expect(query(el, "[data-submit]")!.hasAttribute("disabled")).toBe(false);
});

it("explains an attempted empty submission beside the field with an empty footer", async () => {
  const join = vi.fn();
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  query(el, "[data-submit]")!.click();
  await el.updateComplete;
  expect(join).not.toHaveBeenCalled();
  const field = query(el, "[data-name]")!;
  expect((field as HTMLElement & { error: string }).error).toBe(t("form.name_required"));
  expect(bottomMessage(el)).toBe("");
  expect(query(el, "wt-form-error-summary")).toBeNull();
  expect(submitButton(el).disabled).toBe(true);
  const native = field.shadowRoot!.querySelector("input")!;
  await vi.waitFor(() => expect(field.shadowRoot!.activeElement).toBe(native));
});

it("re-checks the name as it is typed after a refused press, and the button works again once it is filled", async () => {
  const join = vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  query(el, "[data-submit]")!.click();
  await el.updateComplete;

  typeName(el, "Front counter");
  await el.updateComplete;

  expect((query(el, "[data-name]") as HTMLElement & { error: string }).error).toBe("");
  expect(bottomMessage(el)).toBe("");
  expect(submitButton(el).disabled).toBe(false);

  typeName(el, "");
  await el.updateComplete;

  expect(bottomMessage(el)).toBe("");
  expect(submitButton(el).disabled).toBe(true);
  expect(join).not.toHaveBeenCalled();
});

it("posts only the name and shows the two-digit number, announced, with 'waiting to be paired'", async () => {
  const join = vi.fn().mockResolvedValue({ joinId: "jr-9", verificationNumber: "47" });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  await knock(el, "Front counter");
  expect(join).toHaveBeenCalledWith("Front counter");
  expect(join).toHaveBeenCalledTimes(1);
  expect(query(el, "[data-name]")).toBeNull();
  const number = query(el, "[data-number]")!;
  expect(number.textContent!.trim()).toBe("47");
  // ANNOUNCED, not merely styled large: a live region plus a label that reads the digits out.
  expect(number.getAttribute("role")).toBe("status");
  expect(number.getAttribute("aria-label")).toBe(
    t("device.join_number_label").replace("{number}", "47"),
  );
  expect(el.shadowRoot!.textContent).toContain(t("device.join_waiting_title"));
});

it("submits on Enter from the name field itself", async () => {
  // `submitOnEnter` reads the input off `composedPath()`, which is empty on an undispatched event — so
  // this drives a real keydown from the native input inside `wt-input`.
  const join = vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "12" });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  typeName(el, "Pass");
  await el.updateComplete;
  const input = query(el, "[data-name]")!;
  await (input as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const native = input.shadowRoot!.querySelector("input")!;
  native.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await flush(el);
  expect(join).toHaveBeenCalledWith("Pass");
  expect(query(el, "[data-number]")).not.toBeNull();
});

it("keeps the approved till's confirmation and device id despite an older status reply", async () => {
  vi.useFakeTimers();
  try {
    let finishOlderPoll!: (result: { status: "approved" }) => void;
    let finishDetails!: (result: unknown) => void;
    const identity = { deviceId: "jr-77", name: "Patio", formFactor: "pos", kitchenScreens: [] };
    const joinStatus = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishOlderPoll = resolve)))
      .mockResolvedValue({ status: "approved" });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      venueDisplayName: "Harbour Cafe",
      api: stubApi({
        join: vi.fn().mockResolvedValue({ joinId: "jr-77", verificationNumber: "31" }),
        joinStatus,
        getDeviceIdentity: vi
          .fn()
          .mockImplementationOnce(() => new Promise((resolve) => (finishDetails = resolve)))
          .mockResolvedValue(identity),
      }),
    });
    await flushFake(el);
    const enrolled = vi.fn();
    el.addEventListener("enrolled", (e) => enrolled((e as CustomEvent).detail));
    typeName(el, "Front counter");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    // Nothing has been asked yet: the first poll is one interval away, not immediate.
    expect(joinStatus).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(joinStatus).toHaveBeenCalledTimes(1);
    expect(enrolled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    finishOlderPoll({ status: "approved" });
    await flushFake(el);
    expect(query(el, "[data-number]")).not.toBeNull();
    finishDetails(identity);
    await flushFake(el);
    expect(query(el, "h1")?.textContent?.trim()).toBe("Patio is paired");
    expect(el.shadowRoot!.textContent).toContain(
      "It’s now part of Harbour Cafe. Staff can log in.",
    );
    expect(query(el, '[role="status"]')?.textContent).toContain("Opening log in…");
    expect(query(el, "[data-number]")).toBeNull();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(enrolled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(enrolled).toHaveBeenCalledWith({ deviceId: "jr-77" });
    // Approval stops the poll: no further asking against a screen the parent is about to replace.
    const calls = joinStatus.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(joinStatus.mock.calls.length).toBe(calls);
    expect(enrolled).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["kds", "jr-1", "Pass is paired", "Opening kitchen screen…"],
  ["unknown", "jr-1", "Front counter is paired", "Opening…"],
  [undefined, "jr-1", "Front counter is paired", "Opening…"],
  ["pos", "another-device", "Front counter is paired", "Opening…"],
])(
  "shows the paired confirmation for a %s details reply about %s",
  async (formFactor, deviceId, title, status) => {
    vi.useFakeTimers();
    try {
      const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
        venueDisplayName: "Harbour Cafe",
        api: stubApi({
          joinStatus: async () => ({ status: "approved" }),
          getDeviceIdentity: async () => {
            if (formFactor === undefined) throw new Error("Connection lost");
            return { deviceId, name: "Pass", formFactor, kitchenScreens: [] };
          },
        }),
      });
      typeName(el, "Front counter");
      await flushFake(el);
      query(el, "[data-submit]")!.click();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(query(el, "h1")?.textContent?.trim()).toBe(title);
      expect(el.shadowRoot!.textContent).toContain("It’s now part of Harbour Cafe.");
      expect(el.shadowRoot!.textContent).not.toContain("Staff can log in.");
      expect(query(el, '[role="status"]')?.textContent?.trim()).toBe(status);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("keeps waiting through a transient status failure — the admin has not answered either way", async () => {
  vi.useFakeTimers();
  try {
    const joinStatus = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({ status: "pending" });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ joinStatus }),
    });
    await flushFake(el);
    typeName(el, "Front counter");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(2_000);
    await el.updateComplete;
    // Still on the number, still polling — a network blip is not a refusal.
    expect(query(el, "[data-number]")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(joinStatus).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("explains an ended request and gives Try again a new pairing number", async () => {
  vi.useFakeTimers();
  try {
    const join = vi
      .fn()
      .mockResolvedValueOnce({ joinId: "jr-1", verificationNumber: "12" })
      .mockResolvedValue({ joinId: "jr-2", verificationNumber: "89" });
    const joinStatus = vi
      .fn()
      .mockResolvedValueOnce({ status: "not_approved" })
      .mockResolvedValue({ status: "pending" });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ join, joinStatus }),
    });
    await flushFake(el);
    typeName(el, "Front counter");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(2_000);
    await el.updateComplete;
    expect(query(el, "h1")?.textContent?.trim()).toBe("This request has ended");
    expect(query(el, ".hint")?.textContent).toBe("It ran out of time, or a manager stopped it.");
    expect(query(el, "[data-number]")).toBeNull();
    // The refusal stops the poll — the answer is final until the operator knocks again.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(joinStatus).toHaveBeenCalledTimes(1);
    query(el, "[data-retry]")!.click();
    await flushFake(el);
    expect(join).toHaveBeenCalledTimes(2);
    expect(join).toHaveBeenLastCalledWith("Front counter");
    expect(query(el, "[data-number]")!.textContent!.trim()).toBe("89");
  } finally {
    vi.useRealTimers();
  }
});

it("waits after an early ask and shows the number when the dashboard opens pairing", async () => {
  vi.useFakeTimers();
  try {
    const closed = { code: "device.pairing_closed" };
    const join = vi
      .fn()
      .mockRejectedValueOnce(closed)
      .mockRejectedValueOnce(closed)
      .mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" });
    const pairingWindow = vi
      .fn()
      .mockResolvedValueOnce({ open: false })
      .mockResolvedValue({ open: true });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ join, pairingWindow }),
    });
    typeName(el, "Bar tablet");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    expect(el.shadowRoot!.textContent).toContain("Now open the dashboard");
    expect(el.shadowRoot!.textContent).toContain("Bar tablet");
    expect(el.shadowRoot!.textContent).toContain("Add a device");
    expect(query(el, "a")).toBeNull();
    expect(query(el, "[role=alert]")).toBeNull();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(join).toHaveBeenCalledExactlyOnceWith("Bar tablet");
    // The dashboard closes between the read and the first automatic request.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(join).toHaveBeenCalledTimes(2);
    expect(query(el, "[data-number]")).toBeNull();
    expect(query(el, "[data-start-over]")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(join.mock.calls).toEqual([["Bar tablet"], ["Bar tablet"], ["Bar tablet"]]);
    expect(query(el, "[data-number]")!.textContent!.trim()).toBe("47");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(join).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it("retries a failed window read and shows a later join refusal on the name form", async () => {
  vi.useFakeTimers();
  try {
    const join = vi
      .fn()
      .mockRejectedValueOnce({ code: "device.pairing_closed" })
      .mockRejectedValue({ code: "device.join_rate_limited" });
    const pairingWindow = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ open: true });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ join, pairingWindow }),
    });
    typeName(el, "Bar tablet");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(join).toHaveBeenCalledTimes(1);
    expect(query(el, "[data-start-over]")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bottomMessage(el)).toBe("The box can't take this request right now.");
    expect((query(el, "[data-name]") as HTMLElement & { value: string }).value).toBe("Bar tablet");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(join).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("Start over stops waiting, and a late answer cannot pair a new draft", async () => {
  vi.useFakeTimers();
  try {
    const join = vi.fn().mockRejectedValue({ code: "device.pairing_closed" });
    let finish!: (value: { open: boolean }) => void;
    const read = new Promise<{ open: boolean }>((resolve) => {
      finish = resolve;
    });
    const pairingWindow = vi.fn(() => read);
    const joinStatus = vi.fn().mockResolvedValue({ status: "not_approved" });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ join, pairingWindow, joinStatus }),
    });
    typeName(el, "Bar tablet");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(pairingWindow).toHaveBeenCalledTimes(1);
    query(el, "[data-start-over]")!.click();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(joinStatus).not.toHaveBeenCalled();
    expect((query(el, "[data-name]") as HTMLElement & { value: string }).value).toBe("Bar tablet");
    expect(pairingWindow).toHaveBeenCalledTimes(1);

    typeName(el, "New tablet");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    expect(query(el, "[data-start-over]")).not.toBeNull();
    finish({ open: true });
    await flushFake(el);
    expect(join.mock.calls).toEqual([["Bar tablet"], ["New tablet"]]);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["ended", "unauthorized", "lost reply", "later denial", "approved"])(
  "Start over handles %s",
  async (result) => {
    vi.useFakeTimers();
    try {
      const join = vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" });
      let finishPoll!: (status: { status: "not_approved" }) => void;
      let refuseWithdrawal!: (error: Error) => void;
      const joinStatus = vi.fn().mockResolvedValue({ status: "not_approved" });
      if (result === "lost reply") {
        joinStatus.mockImplementationOnce(() => new Promise((resolve) => (finishPoll = resolve)));
      }
      if (result === "later denial") joinStatus.mockResolvedValueOnce({ status: "pending" });
      const withdrawJoin = vi.fn(async () => {
        if (result === "unauthorized") throw { code: "device.unauthorized" };
        if (result === "later denial") throw new Error("offline");
        if (result === "lost reply") return new Promise((_, reject) => (refuseWithdrawal = reject));
        return { status: result };
      });
      const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
        api: stubApi({
          join,
          joinStatus,
          withdrawJoin,
          getDeviceIdentity: vi.fn().mockResolvedValue(undefined),
        }),
      });
      typeName(el, "Bar tablet");
      await flushFake(el);
      query(el, "[data-submit]")!.click();
      await flushFake(el);
      const start = query(el, "[data-start-over]");
      expect(start?.textContent?.trim()).toBe("Start over");
      if (result === "lost reply") await vi.advanceTimersByTimeAsync(2_000);
      start!.focus();
      start!.click();
      await flushFake(el);
      expect(withdrawJoin).toHaveBeenCalledExactlyOnceWith("jr-1", {
        signal: expect.any(AbortSignal),
      });
      if (result === "approved") {
        expect(query(el, "h1")?.textContent?.trim()).toBe("Bar tablet is paired");
        return;
      }
      if (result === "later denial") {
        await vi.advanceTimersByTimeAsync(2_000);
        expect(query(el, "[data-number]")?.textContent?.trim()).toBe("47");
        await vi.advanceTimersByTimeAsync(2_000);
        expect(el.shadowRoot!.activeElement?.textContent?.trim()).toBe("This request has ended");
        return;
      }
      if (result === "lost reply") {
        await vi.advanceTimersByTimeAsync(2_000);
        expect(joinStatus).toHaveBeenCalledTimes(1);
        finishPoll({ status: "not_approved" });
        await flushFake(el);
        expect(query(el, "[data-number]")?.textContent?.trim()).toBe("47");
        expect(start!.hasAttribute("loading")).toBe(true);
        expect(el.shadowRoot!.activeElement).toBe(start);
        refuseWithdrawal(new Error("offline"));
        await flushFake(el);
        expect(query(el, "[role=alert]")?.textContent?.trim()).toBe(codeMessage("server.internal"));
        expect(start!.hasAttribute("loading")).toBe(false);
        expect(el.shadowRoot!.activeElement).toBe(start);
        await vi.advanceTimersByTimeAsync(2_000);
      }
      const field = el.shadowRoot!.querySelector("wt-input")!;
      expect(field?.value).toBe("Bar tablet");
      expect(field.shadowRoot?.activeElement).toBe(field.shadowRoot?.querySelector("input"));
      typeName(el, "Patio");
      await flushFake(el);
      query(el, "[data-submit]")!.click();
      await flushFake(el);
      expect(join.mock.calls).toEqual([["Bar tablet"], ["Patio"]]);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(query(el, "[data-retry]")?.textContent?.trim()).toBe("Try again");
    } finally {
      vi.useRealTimers();
    }
  },
);

it.each(["device.pairing_closed", "device.join_full"])(
  "keeps focus when Try again receives %s",
  async (code) => {
    vi.useFakeTimers();
    try {
      let refuse!: (reason: unknown) => void;
      const join = vi
        .fn()
        .mockResolvedValueOnce({ joinId: "jr-1", verificationNumber: "12" })
        .mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
      const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
        api: stubApi({ join, joinStatus: vi.fn().mockResolvedValue({ status: "not_approved" }) }),
      });
      typeName(el, "Bar tablet");
      await flushFake(el);
      query(el, "[data-submit]")!.click();
      await flushFake(el);
      await vi.advanceTimersByTimeAsync(2_000);
      const retry = query(el, "[data-retry]")!;
      retry.focus();
      retry.click();
      await flushFake(el);
      expect(retry.hasAttribute("loading")).toBe(true);
      expect(el.shadowRoot!.activeElement).toBe(retry);
      refuse({ code });
      await flushFake(el);
      if (code === "device.pairing_closed") {
        expect(query(el, "[data-start-over]")).not.toBeNull();
        expect(el.shadowRoot!.activeElement?.textContent?.trim()).toBe("Now open the dashboard");
      } else {
        const field = el.shadowRoot!.querySelector("wt-input")!;
        expect(field.value).toBe("Bar tablet");
        expect(bottomMessage(el)).toBe(codeMessage(code));
        expect(field.shadowRoot?.activeElement).toBe(field.shadowRoot?.querySelector("input"));
      }
      expect(join).toHaveBeenLastCalledWith("Bar tablet");
    } finally {
      vi.useRealTimers();
    }
  },
);

it("keeps a refusal message until the next press", async () => {
  let settle!: (value: unknown) => void;
  const join = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  await knock(el);
  expect(bottomMessage(el)).toBe(codeMessage("server.internal"));
  expect(submitButton(el).disabled).toBe(false);
  typeName(el, "Front counter 2");
  await el.updateComplete;
  expect(bottomMessage(el)).toBe(codeMessage("server.internal"));
  query(el, "[data-submit]")!.click();
  await el.updateComplete;
  expect(bottomMessage(el)).toBe("");
  settle({ joinId: "jr-1", verificationNumber: "47" });
  await flush(el);
});

it("shows a refusal and the name's own message together when the name is emptied after a refusal", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join: vi.fn().mockRejectedValue({ code: "device.join_full" }) }),
  });
  await flush(el);
  await knock(el);
  typeName(el, "");
  await el.updateComplete;
  expect((query(el, "[data-name]") as HTMLElement & { error: string }).error).toBe(
    t("form.name_required"),
  );
  expect(bottomMessage(el)).toBe(codeMessage("device.join_full"));
});

it("falls back to the generic sentence for a rejection carrying no code at all", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join: vi.fn().mockRejectedValue(new Error("offline")) }),
  });
  await flush(el);
  await knock(el);
  expect(bottomMessage(el)).toBe(codeMessage("server.internal"));
});

it("ignores a second tap while a knock is in flight", async () => {
  let settle!: (value: unknown) => void;
  const join = vi.fn().mockReturnValue(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  typeName(el, "Front counter");
  await el.updateComplete;
  query(el, "[data-submit]")!.click();
  await el.updateComplete;
  query(el, "[data-submit]")!.click();
  settle({ joinId: "jr-1", verificationNumber: "47" });
  await flush(el);
  expect(join).toHaveBeenCalledTimes(1);
});

it("stops polling when disconnected — a torn-down screen leaves no timer running", async () => {
  vi.useFakeTimers();
  try {
    const joinStatus = vi.fn().mockResolvedValue({ status: "pending" });
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ joinStatus }),
    });
    await flushFake(el);
    typeName(el, "Front counter");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(joinStatus).toHaveBeenCalledTimes(1);
    el.remove();
    await vi.advanceTimersByTimeAsync(20_000);
    // Ten intervals have passed against a dead component: the poll was cleared on teardown.
    expect(joinStatus).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("drops a join that resolves after teardown rather than repainting a dead screen", async () => {
  let settle!: (value: unknown) => void;
  const join = vi.fn().mockReturnValue(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  const joinStatus = vi.fn().mockResolvedValue({ status: "pending" });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join, joinStatus }),
  });
  await flush(el);
  typeName(el, "Front counter");
  await el.updateComplete;
  query(el, "[data-submit]")!.click();
  el.remove();
  settle({ joinId: "jr-1", verificationNumber: "47" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  // No number was adopted and no poll was started, so nothing is left ticking.
  expect(query(el, "[data-number]")).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(joinStatus).not.toHaveBeenCalled();
});

it("drops a refusal that lands after teardown", async () => {
  let reject!: (reason: unknown) => void;
  const join = vi.fn().mockReturnValue(
    new Promise((_resolve, r) => {
      reject = r;
    }),
  );
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ join }),
  });
  await flush(el);
  typeName(el, "Front counter");
  await el.updateComplete;
  query(el, "[data-submit]")!.click();
  el.remove();
  reject({ code: "device.pairing_closed" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(bottomMessage(el)).toBe("");
});

it("does not emit `enrolled` for an approval that lands after teardown", async () => {
  vi.useFakeTimers();
  try {
    let settle!: (value: unknown) => void;
    const joinStatus = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
      api: stubApi({ joinStatus }),
    });
    await flushFake(el);
    const enrolled = vi.fn();
    el.addEventListener("enrolled", enrolled);
    typeName(el, "Front counter");
    await flushFake(el);
    query(el, "[data-submit]")!.click();
    await flushFake(el);
    await vi.advanceTimersByTimeAsync(2_000);
    el.remove();
    settle({ status: "approved" });
    await vi.advanceTimersByTimeAsync(0);
    expect(enrolled).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("renders its own language chooser, so a fresh device can be set up in Spanish", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  expect(el.shadowRoot!.querySelector("wt-language-chooser")).not.toBeNull();
});

it("puts the language chooser at the top right, after the theme chooser, above the join form", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  const own = el.shadowRoot!.querySelector("wt-language-chooser")!.getBoundingClientRect();
  const screen = el.getBoundingClientRect();
  const form = el.shadowRoot!.querySelector(".screen")!.getBoundingClientRect();
  expect(own.bottom).toBeLessThanOrEqual(form.top);
  expect(own.top - screen.top).toBeLessThanOrEqual(32);
  expect(screen.right - own.right).toBeLessThanOrEqual(32);
  expect(own.left).toBeGreaterThan(screen.left + screen.width / 2);
});

it("shows the theme chooser just before the language chooser, at the top right", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  const theme = el.shadowRoot!.querySelector<HTMLElement>("[data-test=theme-chooser]")!;
  const language = el.shadowRoot!.querySelector("wt-language-chooser")!;
  const corner = el.shadowRoot!.querySelector(".language-corner")!;
  expect(theme.parentElement).toBe(corner);
  expect(theme.nextElementSibling).toBe(language);
  expect(
    Math.abs(corner.getBoundingClientRect().right - language.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(1);
  expect(theme.getBoundingClientRect().right).toBeLessThanOrEqual(
    language.getBoundingClientRect().left,
  );
  const space1 = parseFloat(getComputedStyle(corner).getPropertyValue("--wt-space-1"));
  expect(space1).toBe(4);
  const own = theme.getBoundingClientRect();
  const next = language.getBoundingClientRect();
  expect(Math.abs(next.left - own.right - space1)).toBeLessThanOrEqual(1);
  expect(Math.abs(own.top + own.height / 2 - (next.top + next.height / 2))).toBeLessThanOrEqual(1);
});

it("the corner has the ⓘ, first", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  const corner = el.shadowRoot!.querySelector(".language-corner")!;
  const about = corner.firstElementChild as HTMLElement & { updateComplete: Promise<unknown> };
  expect(about.localName).toBe("till-about-button");
  await about.updateComplete;
  const info = about.shadowRoot!.querySelector("wt-button.about")!;
  expect(info.getAttribute("aria-label")).toBe(t("about.title"));
});

it("labels the theme chooser in Spanish", async () => {
  const before = currentLocale();
  setLocale("es-ES");
  try {
    const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
    await flush(el);
    const chooser = el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("[data-test=theme-chooser]")!;
    await chooser.updateComplete;
    const trigger = chooser.shadowRoot!.querySelector<HTMLElement>("[data-test=theme-trigger]")!;
    await expect
      .element(page.elementLocator(trigger.shadowRoot!.querySelector("button")!))
      .toHaveAccessibleName("Tema: Según el dispositivo");
  } finally {
    setLocale(before);
  }
});

it("redraws its theme chooser when the theme choice changes", async () => {
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  try {
    chooseTheme("dark");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtThemeChooser>("[data-test=theme-chooser]")!.active).toBe(
      "dark",
    );
  } finally {
    chooseTheme("device");
    localStorage.removeItem(THEME_STORAGE_KEY);
  }
});

it("shows the language's full name at 1280 wide and its short code at 390, always named in full", async () => {
  setLocale("es-ES");
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", { api: stubApi() });
  await flush(el);
  await expectChooserFaces(el.shadowRoot!.querySelector("wt-language-chooser")!, {
    wide: { shown: [spanishLocaleLabel], name: spanishLocaleLabel },
    phone: { shown: ["ES"], name: `ES ${spanishLocaleLabel}` },
  });
});

it("feeds its language chooser from the venue's locale list", async () => {
  const getLocales = vi.fn().mockResolvedValue({
    locales: [
      { code: "es-ES", label: spanishLocaleLabel },
      { code: "en-GB", label: "English" },
    ],
    venueDefault: "es-ES",
  });
  const { el } = await mountWidget<TillEnrolScreen>("till-enrol-screen", {
    api: stubApi({ getLocales }),
  });
  const chooser = el.shadowRoot!.querySelector("wt-language-chooser")!;
  chooser.shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!.click();
  await vi.waitFor(() => {
    const menu = chooser.shadowRoot!.querySelector('[role="menu"]');
    expect(menu?.textContent).toContain("English");
  });
  expect(getLocales).toHaveBeenCalledTimes(1);
});

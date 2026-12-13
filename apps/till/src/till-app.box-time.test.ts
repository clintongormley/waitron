import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { DeviceEquipmentRead, StaffNotice } from "./api/device-session-api.js";
import type { TillApp } from "./till-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { es } from "./i18n/strings.js";
import {
  actionButtons,
  cleanupWidgets,
  expectActionsSideBySide,
  expectActionsStacked,
  pageAt,
  resetPage,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import { emit, mountEquipmentApp, signIn } from "../test/equipment-app.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";

const UNUSABLE: StaffNotice = {
  owner: "fiscal",
  key: "clock.unusable",
  code: "clock.unusable",
  severity: "error",
  params: { clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 },
};
const MARKER: StaffNotice = {
  owner: "box-clock",
  key: "clock.check_time",
  code: "clock.check_time",
  severity: "error",
  params: {},
};

const read = (notices: StaffNotice[]): DeviceEquipmentRead => ({ ...NFC_EQUIPMENT, notices });

async function settle(el: TillApp): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

const strip = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement & { checkTimeOffered: boolean; notices: unknown }>(
    "till-notice-strip",
  );
const dialog = (el: TillApp) => el.shadowRoot!.querySelector("till-box-time-dialog");

async function mounted(first: DeviceEquipmentRead) {
  const getDeviceEquipment = vi.fn().mockResolvedValueOnce(first).mockResolvedValue(read([]));
  const boxClockChallenge = vi
    .fn()
    .mockResolvedValue({ challengeId: "c1", boxAt: new Date().toISOString() });
  const boxClockConfirm = vi.fn().mockResolvedValue({
    confirmationId: "k1",
    stepMs: 0,
    confirmedAt: new Date().toISOString(),
  });
  const { el } = await mountEquipmentApp({
    getDeviceEquipment,
    boxClockChallenge,
    boxClockConfirm,
    listApprovers: vi.fn().mockResolvedValue([]),
  });
  await signIn(el);
  await vi.waitFor(() => expect(strip(el)?.notices).toEqual([UNUSABLE]));
  await settle(el);
  return { el, getDeviceEquipment, boxClockChallenge, boxClockConfirm };
}

describe("the till's Check the time", () => {
  afterEach(cleanupWidgets);

  it("offers it on the strip while the box sends the marker, which is drawn as no line", async () => {
    const { el } = await mounted(read([MARKER, UNUSABLE]));
    expect(strip(el)!.checkTimeOffered).toBe(true);
  });

  it("does not offer it without the marker", async () => {
    const { el } = await mounted(read([UNUSABLE]));
    expect(strip(el)!.checkTimeOffered).toBe(false);
    expect(dialog(el)).toBeNull();
  });

  it("drops the offer on logging out", async () => {
    const { el } = await mounted(read([MARKER, UNUSABLE]));
    expect(strip(el)!.checkTimeOffered).toBe(true);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
    expect((el as unknown as { checkTimeOffered: boolean }).checkTimeOffered).toBe(false);
  });

  it("keeps the offer through a read that could not reach the box's clock", async () => {
    const { el, getDeviceEquipment } = await mounted(read([MARKER, UNUSABLE]));
    getDeviceEquipment.mockResolvedValue({
      ...read([UNUSABLE]),
      noticesUnavailable: ["box-clock"],
    });
    emit(el.shadowRoot!.querySelector("till-shell")!, "open-equipment");
    await vi.waitFor(() => expect(getDeviceEquipment.mock.calls.length).toBeGreaterThan(1));
    await settle(el);
    expect(strip(el)!.checkTimeOffered).toBe(true);
  });

  it("opens the dialog on till-check-time and reads the equipment again at once after a success", async () => {
    const { el, getDeviceEquipment, boxClockConfirm } = await mounted(read([MARKER, UNUSABLE]));
    strip(el)!.dispatchEvent(new CustomEvent("till-check-time", { bubbles: true, composed: true }));
    await settle(el);
    const opened = dialog(el)!;
    expect(opened).not.toBeNull();
    await settle(el);
    const reads = getDeviceEquipment.mock.calls.length;
    opened
      .shadowRoot!.querySelector("wt-box-time-dialog")!
      .shadowRoot!.querySelector<HTMLElement>('[data-box-time="yes"]')!
      .click();
    await settle(el);
    expect(boxClockConfirm).toHaveBeenCalledTimes(1);
    expect(getDeviceEquipment.mock.calls.length).toBe(reads + 1);
    await vi.waitFor(() => expect(strip(el)!.checkTimeOffered).toBe(false));
    opened
      .shadowRoot!.querySelector("wt-box-time-dialog")!
      .shadowRoot!.querySelector<HTMLElement>('[data-box-time="close"]')!
      .click();
    await settle(el);
    expect(dialog(el)).toBeNull();
  });
});

describe("Check the time's buttons, in Spanish", () => {
  const locale = currentLocale();
  afterEach(() => {
    cleanupWidgets();
    setLocale(locale);
  });

  const agrees = () => Promise.resolve({ challengeId: "c1", boxAt: new Date().toISOString() });
  const differs = () => Promise.resolve({ challengeId: "c1", boxAt: "2001-01-02T03:04:00.000Z" });
  const refusing = (reason: string) => () => Promise.reject({ code: "clock.set_refused", reason });
  const never = () => new Promise(() => {});

  /** The dialog at `width` after the box's answers and the presses that reach a step. */
  async function stepAt(
    width: number,
    challenge: () => Promise<unknown>,
    presses: readonly string[],
    confirm?: () => Promise<unknown>,
    height = 844,
  ): Promise<Element> {
    onTestFinished(resetPage);
    await usePhoneFont();
    const { el, boxClockChallenge, boxClockConfirm } = await mounted(read([MARKER, UNUSABLE]));
    setLocale("es-ES");
    boxClockChallenge.mockImplementation(challenge);
    if (confirm !== undefined) boxClockConfirm.mockImplementation(confirm);
    strip(el)!.dispatchEvent(new CustomEvent("till-check-time", { bubbles: true, composed: true }));
    await settle(el);
    const opened = dialog(el)!;
    for (const name of presses) {
      opened
        .shadowRoot!.querySelector("wt-box-time-dialog")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-box-time="${name}"]`)!
        .click();
      await settle(el);
    }
    await pageAt(width, height);
    return opened
      .shadowRoot!.querySelector("wt-box-time-dialog")!
      .shadowRoot!.querySelector("wt-form-actions")!;
  }

  it.each([
    ["waits for the box's time", [es["box_time.close"]], never, []],
    [
      "asks whether the time is right",
      [es["box_time.close"], es["box_time.no"], es["box_time.yes"]],
      agrees,
      [],
    ],
    [
      "asks which time is right",
      [
        es["box_time.close"],
        es["box_time.server"],
        es["box_time.device"],
        es["box_time.both_wrong"],
      ],
      differs,
      [],
    ],
    ["asks to correct this device", [es["box_time.close"]], differs, ["both-wrong"]],
    ["says the time is confirmed", [es["box_time.close"]], agrees, ["yes"]],
    [
      "offers a new check after a refusal",
      [es["box_time.close"], es["box_time.check_again"]],
      agrees,
      ["yes"],
      refusing("stale"),
    ],
    [
      "offers the administrator's sign-in after a refusal",
      [es["box_time.close"], es["box_time.admin"]],
      agrees,
      ["yes"],
      refusing("not_start_up"),
    ],
  ] as const)(
    "at 390 px are stacked, Close at the top, when it %s",
    async (_step, labels, challenge, presses, confirm?) => {
      const row = await stepAt(390, challenge, presses, confirm);
      await vi.waitFor(() => expectActionsStacked(row, labels), 5_000);
    },
  );

  it.each([
    [
      "asks whether the time is right",
      [es["box_time.close"], es["box_time.no"], es["box_time.yes"]],
      agrees,
      [],
    ],
    [
      "asks which time is right",
      [
        es["box_time.close"],
        es["box_time.server"],
        es["box_time.device"],
        es["box_time.both_wrong"],
      ],
      differs,
      [],
    ],
    [
      "offers a new check after a refusal",
      [es["box_time.close"], es["box_time.check_again"]],
      agrees,
      ["yes"],
      refusing("stale"),
    ],
    [
      "offers the administrator's sign-in after a refusal",
      [es["box_time.close"], es["box_time.admin"]],
      agrees,
      ["yes"],
      refusing("not_start_up"),
    ],
  ] as const)(
    "at 1024 px are side by side when it %s",
    async (_step, labels, challenge, presses, confirm?) => {
      const row = await stepAt(1024, challenge, presses, confirm);
      await vi.waitFor(() => expectActionsSideBySide(row, labels), 5_000);
    },
  );

  it("at 700 px keep Close first on the first line where the three choices take two", async () => {
    const row = await stepAt(700, differs, []);
    await vi.waitFor(async () => {
      const [close, ...choices] = await actionButtons(row);
      expect(close!.label).toBe(es["box_time.close"]);
      expect(close!.left).toBeCloseTo(0, 0);
      expect(close!.top).toBeCloseTo(choices[0]!.top, 0);
      expect(choices.at(-1)!.top).toBeGreaterThan(close!.top);
    }, 5_000);
  });

  it("on a small phone held sideways leave room to read every line of the two times above them", async () => {
    const row = await stepAt(568, differs, [], undefined, 320);
    const body = row.closest("wt-dialog")!.shadowRoot!.querySelector("[part=body]")!;
    const lines = [...row.parentElement!.querySelectorAll("[data-box-time-words] :is(p, dt, dd)")];
    expect(lines.length).toBeGreaterThan(4);
    await vi.waitFor(() => {
      for (const line of lines) {
        line.scrollIntoView({ block: "start" });
        const { top, bottom } = line.getBoundingClientRect();
        expect(top, line.textContent!).toBeGreaterThanOrEqual(
          Math.floor(body.getBoundingClientRect().top),
        );
        expect(bottom, line.textContent!).toBeLessThanOrEqual(row.getBoundingClientRect().top);
      }
    }, 5_000);
  });
});

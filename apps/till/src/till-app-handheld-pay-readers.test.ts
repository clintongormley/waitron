import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { WtCombobox } from "@waitron/ui";
import { mountWidget } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { currentLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { BillPaymentAsk, BillPaymentResult } from "./api/payments-api.js";
import type {
  DeviceEquipment,
  EquipmentChange,
  EquipmentItem,
  RoleEquipment,
} from "./api/device-session-api.js";
import type { TillDeviceSheet } from "./widgets/device-sheet.js";
import { installNfc, READER_ID } from "../test/equipment-nfc.js";
import { SUBMIT_RETRY_PAUSE_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  BAR_PRINTER,
  billOf,
  cash,
  dialog,
  closeBillPay,
  equipmentItem,
  SECOND_READER,
  roleOf,
  tableOrder,
  flush,
  inDialog,
  paymentStart,
  deviceSheet,
  deviceSheetOpen,
  openDeviceSheet,
  choosePayMethod,
  choosePayWay,
  answerOwnReceipt,
  skipGuestBill,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  stubApi,
  takenOf,
  text,
  type,
  splitAmong,
  paidScreen,
  expectReaderChecks,
  readerReplies,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import {
  invoiceOf,
  wholeCard,
  onPhone,
  openPhoneTable,
  inOrder,
  pressPaySheet,
  THIRD_READER,
  MARC,
  presented,
  closePresentedPay,
  inPresented,
  devicesOf,
  devicesOpen,
  nfcReader,
  api,
  mountApp,
  sent,
  setApi,
} from "../test/handheld-pay-app.js";
import { spanishSecondDeviceName } from "../test/i18n/till-app-text.js";

describe("till-app: a phone's first payment picks up the one free reader (default 18)", () => {
  /** No reader chosen, and `offered` the profile's only reader. */
  const firstUse = (offered: EquipmentItem = SECOND_READER): DeviceEquipment => ({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", null, [offered]),
    ],
  });
  const holding = (reader: EquipmentItem): DeviceEquipment => ({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", reader, [reader]),
    ],
  });
  const pickOf = (id: string): EquipmentChange => ({
    role: "card_terminal",
    selection: { id },
    via: "list",
    takeOver: false,
  });

  /** Each pick waits until its own `answer` (or `refuse`) is called. */
  function heldPicks() {
    const answers: Array<{ ok: () => void; fail: (error: unknown) => void }> = [];
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          const id = typeof change.selection === "object" ? change.selection.id : "";
          const reader = [SECOND_READER, THIRD_READER].find((each) => each.id === id)!;
          answers.push({ ok: () => resolve(holding(reader)), fail: reject });
        }),
    );
    return { setDeviceEquipment, answers };
  }

  /** The open sheet: the bill's dialog, else the presented bill's. */
  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  const expanded = (el: TillApp) => String(devicesOpen(el));
  async function readerField(el: TillApp): Promise<WtCombobox> {
    await sheet(el)!.updateComplete;
    await row(el).updateComplete;
    return row(el).shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="cardReaderId"]')!;
  }
  async function summary(el: TillApp): Promise<string> {
    await sheet(el)!.updateComplete;
    await row(el).updateComplete;
    const root = row(el).shadowRoot!;
    return (
      text(root.querySelector("[data-pay-equipment-summary]")) ||
      text(
        root
          .querySelector('wt-combobox[name="cardReaderId"]')
          ?.shadowRoot?.querySelector(".trigger") ?? null,
      )
    );
  }
  async function closeSheet(el: TillApp): Promise<void> {
    if (dialog(el) !== null) await closeBillPay(el);
    else await closePresentedPay(el);
    await flush(el);
  }

  async function firstUsePhone(
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    tillOver: Record<string, unknown> = {},
  ) {
    setApi(
      stubApi(
        onPhone(
          { getDeviceEquipment: vi.fn().mockResolvedValue(firstUse()), ...overrides },
          tillOver,
        ),
      ),
    );
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    return { el, order };
  }

  const placed = { getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]) };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, picks up the one free reader as the sheet opens and keeps the row closed naming it",
    async (_path, over) => {
      const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
      const { el, order } = await firstUsePhone({ ...over, setDeviceEquipment });
      expect(setDeviceEquipment).not.toHaveBeenCalled();

      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);

      expect(setDeviceEquipment.mock.calls[0]![0]).toEqual(pickOf(SECOND_READER.id));
      expect(expanded(el)).toBe("false");
      expect(await summary(el)).toContain("Lector 2");
    },
  );

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, a refused automatic pick opens the row with the reader empty and the refusal under it",
    async (_path, over) => {
      const { setDeviceEquipment, answers } = heldPicks();
      const { el, order } = await firstUsePhone({ ...over, setDeviceEquipment });
      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);
      expect(expanded(el)).toBe("false");

      answers[0]!.fail({ code: "device.equipment_held", status: 409 });
      await flush(el);

      expect(devicesOpen(el)).toBe(true);
      const reader = await readerField(el);
      expect(reader.value).toBe("");
      expect(reader.error).toBe(codeMessage("device.equipment_held"));
      expect(setDeviceEquipment).toHaveBeenCalledOnce();
    },
  );

  it("an automatic pick with no answer opens the device sheet and says it was not saved", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const { el, order } = await firstUsePhone({ setDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());

    answers[0]!.fail(new TypeError("Failed to fetch"));
    await flush(el);

    expect(devicesOpen(el)).toBe(true);
    const reader = await readerField(el);
    expect(reader.value).toBe("");
    expect(reader.error).toBe(t("pay_equipment.not_saved"));
  });

  it("closing and reopening the sheet while the pick is out sends no second pick", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const { el, order } = await firstUsePhone({ setDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());

    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);
    vi.mocked(api.getDeviceEquipment).mockResolvedValue(holding(SECOND_READER));
    answers[0]!.ok();
    await flush(el);
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(await summary(el)).toContain("Lector 2");
  });

  it("the 15-second equipment poll answering meanwhile sends no second pick", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    const reads = getDeviceEquipment.mock.calls.length;

    await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);
    expect(getDeviceEquipment.mock.calls.length).toBeGreaterThan(reads);
    answers[0]!.fail({ code: "reader.payment_in_progress", status: 409 });
    await flush(el);
    await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(devicesOpen(el)).toBe(true);
  });

  it("a tap arriving before the opening read answers takes the reader, and nothing is picked by itself", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse(THIRD_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);
    expect(opening).toHaveLength(1);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    opening[0]!(firstUse(THIRD_READER));
    await flush(el);
    answers[0]!.ok();
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]![0]).toMatchObject({ via: "scan" });
  });

  it("a tap refused before the opening read answers leaves the reader to the waiter", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse(THIRD_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    answers[0]!.fail({ code: "device.equipment_held", status: 409 });
    await flush(el);
    for (const answer of opening) answer(firstUse(THIRD_READER));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(devicesOpen(el)).toBe(true);
  });

  it("an opening read answering while a cash payment is out picks up no reader", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? cash("120.00", "0.00") : wholeCard,
    );
    const { el, order } = await firstUsePhone({
      setDeviceEquipment,
      getDeviceEquipment,
      takeBillPayment,
      previewBillPayment,
    });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);
    expect(opening).toHaveLength(1);

    await takeCash(el, { tendered: "120" });
    expect(takeBillPayment).toHaveBeenCalledOnce();
    opening[0]!(firstUse());
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a phone that held Lector 2 earlier in the page and lost it picks nothing by itself", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(THIRD_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockResolvedValue(firstUse(THIRD_READER));

    await pressPaySheet(el, order);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
    expect(devicesOpen(el)).toBe(true);
    expect((await readerField(el)).value).toBe("");
  });

  it("a reader the waiter picked earlier in the page counts as having had one", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(THIRD_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER, THIRD_READER]),
      ],
    });
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    expect(devicesOpen(el)).toBe(true);
    const combobox = await readerField(el);
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith("Lector 3"),
    )!;
    await userEvent.click(option);
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledOnce();

    getDeviceEquipment.mockResolvedValue(firstUse(SECOND_READER));
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
  });

  it("does not pick the sole free reader on a cash-only profile", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment }, undefined, {
      capabilities: ["take-cash", "print-receipt"],
    });
    await pressPaySheet(el, order);
    await flush(el);
    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a practice phone picks up no real reader", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    setApi(
      stubApi(
        onPhone(
          { getDeviceEquipment: vi.fn().mockResolvedValue(firstUse()), setDeviceEquipment },
          {
            cardProvider: "simulator",
            activeReaders: [],
          },
        ),
      ),
    );
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    await pressPaySheet(el, await openPhoneTable(el));
    await flush(el);

    expect(dialog(el)!.fixedReader).not.toBeNull();
    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a reader another phone holds is never picked up by itself", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const held = {
      ...SECOND_READER,
      heldBy: { deviceId: "d2", deviceName: spanishSecondDeviceName, personName: null },
    };
    const { el, order } = await firstUsePhone({
      setDeviceEquipment,
      getDeviceEquipment: vi.fn().mockResolvedValue(firstUse(held)),
    });

    await pressPaySheet(el, order);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
    expect(devicesOpen(el)).toBe(true);
  });

  it("an opening read that never answers is cut off, and the device sheet opens with nothing picked", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockImplementation(
      (options?: { signal?: AbortSignal }) =>
        new Promise<DeviceEquipment>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      inOrder(order, "[data-pay-sheet]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await skipGuestBill(el, async (app) => {
        await vi.advanceTimersByTimeAsync(0);
        await app.updateComplete;
      });
      await sheet(el)!.updateComplete;
      expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
      expect(expanded(el)).toBe("false");

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      await el.updateComplete;
      await sheet(el)!.updateComplete;
      await row(el).updateComplete;
      expect(devicesOpen(el)).toBe(true);
      expect(setDeviceEquipment).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("an automatic pick refused while a reopened sheet's opening read is out keeps the device sheet closed until that read answers", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    expect(reads).toHaveLength(1);

    answers[0]!.fail({ code: "device.equipment_held", status: 409 });
    await flush(el);
    expect(expanded(el)).toBe("false");

    const held = {
      ...SECOND_READER,
      heldBy: { deviceId: "d2", deviceName: spanishSecondDeviceName, personName: null },
    };
    for (const read of reads) read(firstUse(held));
    await flush(el);
    await row(el).updateComplete;
    expect(devicesOpen(el)).toBe(true);
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
  });

  it("an earlier opening's read failing after the sheet reopened leaves the device sheet to the newer opening", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const reads: Array<{ ok: (equipment: DeviceEquipment) => void; fail: (e: unknown) => void }> =
      [];
    getDeviceEquipment.mockImplementation(
      () =>
        new Promise<DeviceEquipment>((resolve, reject) =>
          reads.push({ ok: resolve, fail: reject }),
        ),
    );
    await pressPaySheet(el, order);
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    expect(reads).toHaveLength(2);

    reads[0]!.fail(new TypeError("Failed to fetch"));
    await flush(el);
    expect(expanded(el)).toBe("false");
    expect(setDeviceEquipment).not.toHaveBeenCalled();

    reads[1]!.ok(firstUse());
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(expanded(el)).toBe("false");
    expect(await summary(el)).toContain("Lector 2");
  });

  it("when the equipment held offers no reader but the opening read finds one, the pick is sent and the device sheet stays open", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]), roleOf("card_terminal", null, [])],
    });
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockResolvedValue(firstUse());

    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);

    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual(pickOf(SECOND_READER.id));
    expect(devicesOpen(el)).toBe(true);
    expect((await readerField(el)).value).toBe(SECOND_READER.id);
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["picked", "light", 390],
    ["picked", "dark", 390],
    ["refused", "light", 390],
    ["refused", "dark", 390],
    ["picked", "light", 1280],
    ["picked", "dark", 1280],
  ] as const)("looks right %s, %s at %i px", async (state, theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const setDeviceEquipment =
        state === "picked"
          ? vi.fn().mockResolvedValue(holding(SECOND_READER))
          : vi.fn().mockRejectedValue({ code: "device.equipment_held", status: 409 });
      // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
      const { el, order } = await firstUsePhone({ setDeviceEquipment }, theme, {
        locale: "es-ES",
      });
      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);
      await row(el)?.updateComplete;
      expect(expanded(el)).toBe(String(state === "refused"));
      expect(currentLocale()).toBe("es-ES");
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${state}-${theme}-${width}`, background);
      if (theme === "dark")
        expect(background).not.toBe(lookBackgrounds.get(`${state}-light-${width}`));
      const shot = `__screenshots__/look/a796-first-use-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-first-use-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const rowBox = row(el).getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("till-app: why the sheet's reader has gone (default 19)", () => {
  const withReader = (reader: RoleEquipment): DeviceEquipment => ({
    roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]), reader],
  });
  const holding = (reader: EquipmentItem) =>
    withReader(roleOf("card_terminal", reader, [reader, THIRD_READER]));
  const takenByMarc = withReader(
    roleOf("card_terminal", null, [{ ...SECOND_READER, heldBy: MARC }, THIRD_READER]),
  );
  const OFF = { ...SECOND_READER, available: false };
  const switchedOff = withReader(roleOf("card_terminal", OFF, [OFF, THIRD_READER]));
  const unpaired = withReader({
    ...roleOf("card_terminal", OFF, [OFF, THIRD_READER]),
    resolved: null,
  });
  const dropped = withReader(roleOf("card_terminal", null, [THIRD_READER]));

  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  async function reason(el: TillApp): Promise<{ line: string; hint: string | null } | null> {
    await sheet(el)!.updateComplete;
    await row(el)?.updateComplete;
    const box = row(el)?.shadowRoot!.querySelector("[data-pay-reader-reason]");
    if (box == null) return null;
    const hint = box.querySelector("[data-pay-reader-hint]");
    return {
      line: text(box.querySelector("[data-pay-reader-line]")),
      hint: hint === null ? null : text(hint),
    };
  }
  async function closeSheet(el: TillApp): Promise<void> {
    if (dialog(el) !== null) await closeBillPay(el);
    else await closePresentedPay(el);
    await flush(el);
  }
  const placed = { getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]) };

  /** A phone that held Lector 2 when the table opened; the sheet's opening read answers `then`. */
  async function lostPhone(
    then: DeviceEquipment,
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    tillOver: Record<string, unknown> = {},
  ) {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    setApi(stubApi(onPhone({ getDeviceEquipment, ...overrides }, tillOver)));
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    getDeviceEquipment.mockResolvedValue(then);
    await pressPaySheet(el, order);
    await flush(el);
    return { el, order, getDeviceEquipment };
  }

  const takenLine = () =>
    t("equipment.taken_person")
      .replace("{item}", "Lector 2")
      .replace("{device}", spanishSecondDeviceName)
      .replace("{person}", "Marc");

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, a reader another phone took opens the row saying who took it, and to choose the one in hand",
    async (_path, over) => {
      const { el } = await lostPhone(takenByMarc, over);

      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: takenLine(),
        hint: t("pay_equipment.choose_reader_in_use"),
      });
    },
  );

  it.each([
    ["switched off", switchedOff],
    ["unpaired", unpaired],
  ] as const)("a %s reader says it is switched off", async (_how, then) => {
    const { el } = await lostPhone(then);

    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toEqual({
      line: t("equipment.switched_off").replace("{item}", "Lector 2"),
      hint: null,
    });
  });

  it("a switched-off reader says so on a freshly mounted page too", async () => {
    const { el } = await lostPhone(switchedOff, {
      getDeviceEquipment: vi.fn().mockResolvedValue(switchedOff),
    });

    expect(await reason(el)).toEqual({
      line: t("equipment.switched_off").replace("{item}", "Lector 2"),
      hint: null,
    });
  });

  it.each([
    ["bill", {}, dropped],
    ["bill without another reader", {}, withReader(roleOf("card_terminal", null, []))],
    ["presented", placed, dropped],
    ["presented without another reader", placed, withReader(roleOf("card_terminal", null, []))],
  ] as const)(
    "on the %s path, a reader taken off the list says it is no longer available",
    async (_path, over, equipment) => {
      const { el } = await lostPhone(equipment, over);

      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: t("pay_equipment.reader_gone").replace("{item}", "Lector 2"),
        hint: null,
      });
    },
  );

  it("a reader the server has forgotten, on a freshly mounted page, gets no line", async () => {
    const { el } = await lostPhone(takenByMarc, {
      getDeviceEquipment: vi.fn().mockResolvedValue(takenByMarc),
    });

    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toBeNull();
  });

  it("a practice phone gets no missing-reader line", async () => {
    const { el } = await lostPhone(takenByMarc, {}, undefined, {
      cardProvider: "simulator",
      activeReaders: [],
    });

    expect(await reason(el)).toBeNull();
  });

  it("the line goes once the phone has a ready reader again, and stays gone when it loses that one without being told why", async () => {
    const { el, order, getDeviceEquipment } = await lostPhone(takenByMarc);
    expect(await reason(el)).not.toBeNull();

    await closeSheet(el);
    getDeviceEquipment.mockResolvedValue(holding(THIRD_READER));
    await pressPaySheet(el, order);
    await flush(el);
    expect(await reason(el)).toBeNull();

    await closeSheet(el);
    getDeviceEquipment.mockResolvedValue(withReader(roleOf("card_terminal", null, [THIRD_READER])));
    await pressPaySheet(el, order);
    await flush(el);
    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toBeNull();
  });

  it("the line stays when the sheet opens again on a read that says the same", async () => {
    const { el, order } = await lostPhone(takenByMarc);
    await closeSheet(el);
    await pressPaySheet(el, order);
    await flush(el);

    expect(await reason(el)).toEqual({
      line: takenLine(),
      hint: t("pay_equipment.choose_reader_in_use"),
    });
  });

  it("picking Lector 2 again from the list after the takeover asks today's question", async () => {
    const { el } = await lostPhone(takenByMarc);
    const combobox = row(el).shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith("Lector 2"),
    )!;
    await userEvent.click(option);
    await flush(el);
    await row(el).updateComplete;

    expect(text(row(el).shadowRoot!.querySelector("[data-equipment-confirm] p"))).toBe(
      t("equipment.take_question_person")
        .replace("{item}", "Lector 2")
        .replace("{device}", spanishSecondDeviceName)
        .replace("{person}", "Marc"),
    );
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["light", 390],
    ["dark", 390],
    ["light", 1280],
    ["dark", 1280],
  ] as const)("looks right taken, %s at %i px", async (theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
      const { el } = await lostPhone(takenByMarc, {}, theme, { locale: "es-ES" });
      await row(el).updateComplete;
      expect(currentLocale()).toBe("es-ES");
      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: takenLine(),
        hint: t("pay_equipment.choose_reader_in_use"),
      });
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") expect(background).not.toBe(lookBackgrounds.get(`light-${width}`));
      const shot = `__screenshots__/look/a796-reader-taken-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-reader-taken-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const reasonBox = row(el)
        .shadowRoot!.querySelector("[data-pay-reader-reason]")!
        .getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          reasonInside: reasonBox.left >= box.left && reasonBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("till-app: a reader refused at Take payment, and a printer that has gone (default 19)", () => {
  const TERRACE_PRINTER = equipmentItem("p2", "Terraza");
  const UNAVAILABLE_BAR_PRINTER = { ...BAR_PRINTER, available: false };

  const holding = (
    receipt: RoleEquipment = roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
  ): DeviceEquipment => ({
    roles: [receipt, roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER])],
  });
  const takenByMarc: DeviceEquipment = {
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", null, [{ ...SECOND_READER, heldBy: MARC }, THIRD_READER]),
    ],
  };
  const notHeld = () => ({ code: "reader.not_held", status: 409 });

  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  async function settled(el: TillApp): Promise<TillDeviceSheet> {
    await flush(el);
    await sheet(el)!.updateComplete;
    await row(el)?.updateComplete;
    return row(el);
  }
  const field = (el: TillApp, name: string) =>
    row(el).shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;
  const printerWarning = (el: TillApp) =>
    row(el).shadowRoot!.querySelector("[data-pay-printer-warning]")?.textContent!.trim();
  const bottom = (el: TillApp) =>
    sheet(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
  const shownText = (root: ParentNode): string =>
    [...root.querySelectorAll("*")]
      .map((node) => (node.shadowRoot === null ? "" : shownText(node.shadowRoot)))
      .join(" ") + ` ${root.textContent ?? ""}`;

  /** How many times each of the stub API's requests has been called. */
  const apiCalls = (): Record<string, number> =>
    Object.fromEntries(
      Object.entries(api).map(([name, request]) => {
        expect(vi.isMockFunction(request), name).toBe(true);
        return [name, vi.mocked(request as () => unknown).mock.calls.length];
      }),
    );
  const apiCallsSince = (before: Record<string, number>): Record<string, number> =>
    Object.fromEntries(
      Object.entries(apiCalls())
        .map(([name, count]) => [name, count - (before[name] ?? 0)] as const)
        .filter(([, count]) => count > 0),
    );

  async function billReadyToCharge(overrides: Record<string, unknown> = {}) {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const { el } = await mountApp(onPhone({ getDeviceEquipment, ...overrides }));
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const charge = await readyBillCharge(el);
    return { el, order, getDeviceEquipment, charge };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("a card refused reader.not_held on its first send", () => {
    it("on the bill path, says so under the reader field, reads the equipment once, and opens the device sheet with the reader empty", async () => {
      const { el, getDeviceEquipment } = await billReadyToCharge({
        takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
      });
      getDeviceEquipment.mockResolvedValue(takenByMarc);
      const readsBefore = getDeviceEquipment.mock.calls.length;
      const before = apiCalls();

      await takeBillPaymentFromDialog(el);
      await settled(el);

      expect(sent()).toHaveLength(1);
      expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
      // The bill's own re-reads after a refusal, the refused send, and the one equipment read.
      expect(apiCallsSince(before)).toEqual({
        getTablesState: 1,
        getPartyBills: 1,
        getTabLines: 1,
        listGroups: 1,
        getBillBalance: 1,
        previewBillPayment: 1,
        takeBillPayment: 1,
        getDeviceEquipment: 1,
      });
      expect(getDeviceEquipment.mock.calls.at(-1)).toEqual([{ signal: expect.any(AbortSignal) }]);
      expect(devicesOpen(el)).toBe(true);
      expect(field(el, "cardReaderId").value).toBe("");
      expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      expect(bottom(el)).toBe("");
      expect(shownText(dialog(el)!.shadowRoot!).split(t("bill_pay.reader_not_held"))).toHaveLength(
        2,
      );
    });

    it.each([
      ["phone", true],
      ["wide till", false],
    ] as const)(
      "on the presented path on a %s, opens the device sheet with the reader refusal",
      async (_width, smallScreen) => {
        const viewport = { width: innerWidth, height: innerHeight };
        onTestFinished(() => page.viewport(viewport.width, viewport.height));
        await page.viewport(smallScreen ? 390 : 1280, 900);
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const pay = vi.fn().mockRejectedValue(notHeld());
        const { el } = await mountApp(
          onPhone({
            smallScreen,
            getDeviceEquipment,
            pay,
            getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
          }),
        );
        const order = await openPhoneTable(el);
        if (!smallScreen) await expect.poll(() => order.wide).toBe(true);
        await pressPaySheet(el, order);
        await presented(el)!.updateComplete;
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        const readsBefore = getDeviceEquipment.mock.calls.length;

        presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
        await settled(el);

        expect(pay).toHaveBeenCalledOnce();
        expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
        expect(getDeviceEquipment.mock.calls.at(-1)).toEqual([{ signal: expect.any(AbortSignal) }]);
        expect(inPresented(el, "till-device-sheet")).not.toBeNull();
        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").value).toBe("");
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
        expect(bottom(el)).toBe("");
        expect(
          shownText(presented(el)!.shadowRoot!).split(t("bill_pay.reader_not_held")),
        ).toHaveLength(2);
      },
    );

    const rereads = [
      ["fails with no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
      ["still shows the phone holding the reader", () => Promise.resolve(holding())],
    ] as const;

    it.each(rereads)(
      "on the bill path, the device sheet opens with the refusal under the reader field when the re-read %s",
      async (_name, reread) => {
        const { el, getDeviceEquipment } = await billReadyToCharge({
          takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
        });
        expect(devicesOpen(el)).toBe(false);
        getDeviceEquipment.mockImplementation(reread);

        await takeBillPaymentFromDialog(el);
        await settled(el);

        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      },
    );

    it.each(rereads)(
      "on the presented path, the row opens with the refusal under the reader field when the re-read %s",
      async (_name, reread) => {
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const { el } = await mountApp(
          onPhone({
            getDeviceEquipment,
            pay: vi.fn().mockRejectedValue(notHeld()),
            getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
          }),
        );
        const order = await openPhoneTable(el);
        await pressPaySheet(el, order);
        await settled(el);
        expect(devicesOpen(el)).toBe(false);
        getDeviceEquipment.mockImplementation(reread);

        presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
        await settled(el);

        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      },
    );

    it("a re-read that never answers is cut off at the request limit", async () => {
      const { getDeviceEquipment, charge } = await billReadyToCharge({
        takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
      });
      const signals: AbortSignal[] = [];
      getDeviceEquipment.mockImplementation(
        (options?: { signal?: AbortSignal }) =>
          new Promise<DeviceEquipment>((_resolve, reject) => {
            if (options?.signal !== undefined) signals.push(options.signal);
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(signals).toHaveLength(1);
      expect(signals[0]!.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      expect(signals[0]!.aborted).toBe(true);
    });
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["reader-refused", "light", 390],
    ["reader-refused", "dark", 390],
    ["reader-refused", "light", 1280],
    ["reader-refused", "dark", 1280],
    ["printer-off", "light", 390],
    ["printer-off", "dark", 390],
    ["printer-off", "light", 1280],
    ["printer-off", "dark", 1280],
  ] as const)("looks right, %s, %s at %i px", async (state, theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const refused = state === "reader-refused";
      const getDeviceEquipment = vi
        .fn()
        .mockResolvedValue(
          refused
            ? holding()
            : holding(
                roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [
                  UNAVAILABLE_BAR_PRINTER,
                  TERRACE_PRINTER,
                ]),
              ),
        );
      setApi(
        stubApi(
          onPhone(
            { getDeviceEquipment, takeBillPayment: vi.fn().mockRejectedValue(notHeld()) },
            // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
            { locale: "es-ES" },
          ),
        ),
      );
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await choosePayMethod(el, "card");
      if (refused) {
        await readyBillCharge(el);
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        await takeBillPaymentFromDialog(el);
      }
      await settled(el);
      expect(currentLocale()).toBe("es-ES");
      expect(devicesOpen(el)).toBe(refused);
      if (refused) expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      else
        expect(printerWarning(el)).toBe(
          t("pay_equipment.printer_switched_off").replace("{item}", "Barra"),
        );
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${state}-${theme}-${width}`, background);
      if (theme === "dark")
        expect(background).not.toBe(lookBackgrounds.get(`${state}-light-${width}`));
      const shot = `__screenshots__/look/a796-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const rowBox = row(el).getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("a retry after a network failure refused reader.not_held says the server could not check it, never that nothing was charged (review 2's C1)", async () => {
    const answers: ((error: unknown) => void)[] = [];
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
    );
    const { el, getDeviceEquipment } = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
    });
    getDeviceEquipment.mockResolvedValue(takenByMarc);
    const readsBefore = getDeviceEquipment.mock.calls.length;
    await takeBillPaymentFromDialog(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      answers[0]!(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    expect(answers).toHaveLength(2);
    answers[1]!(notHeld());
    await settled(el);

    expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
    expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(t("bill_pay.reader_not_held"));
    expect(row(el) === null ? "" : (field(el, "cardReaderId")?.error ?? "")).toBe("");
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore);
  });

  /** The sentence of `bill_pay.reader_not_held` that says nothing was charged. */
  const notCharged = () => t("bill_pay.reader_not_held").split(". ").at(-1)!;

  /** The presented sheet's Take, pressed and settled. */
  async function pressTake(el: TillApp): Promise<TillDeviceSheet> {
    presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    return settled(el);
  }

  /** A press refused `reader.not_held` on a bill with an earlier card of unknown outcome: the
   * reader field says so, the red line is `line`, the row is open, one equipment read is sent, and
   * nothing anywhere says no card was charged. */
  async function expectUnknownRefusal(
    el: TillApp,
    getDeviceEquipment: Mock,
    act: () => Promise<TillDeviceSheet>,
    reread: DeviceEquipment = takenByMarc,
    line = "",
  ): Promise<void> {
    getDeviceEquipment.mockResolvedValue(reread);
    const readsBefore = getDeviceEquipment.mock.calls.length;
    await act();
    expect(devicesOpen(el)).toBe(true);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held_unknown"));
    expect(bottom(el)).toBe(line);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(codeMessage("reader.not_held")).toContain(notCharged());
    expect(shownText(sheet(el)!.shadowRoot!)).not.toContain(notCharged());
  }

  it.each([
    [
      "a send with no answer",
      (pay: Mock) =>
        pay.mockImplementationOnce(
          async (_req, options?: { onSubmission?: (id: string) => void }) => {
            options?.onSubmission?.("sub-1");
            throw new TypeError("Failed to fetch");
          },
        ),
      () => t("sale.unconfirmed"),
      "deferred_close.payment_unconfirmed",
    ],
    [
      "a reader that did not answer",
      (pay: Mock) => pay.mockResolvedValueOnce({ outcome: "timeout" }),
      () => `${t("card.no_answer")}. ${t("card.pending_check")}`,
      // Sent under no submission id, so Pay still offers every way.
      null,
    ],
  ] as const)(
    "on the presented path, every press after %s refused reader.not_held asks for the reader and says the earlier card got no answer, never that nothing was charged",
    async (_name, first, shownFirst, after) => {
      const line = after === null ? "" : t(after);
      const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
      const pay = vi.fn();
      first(pay);
      pay.mockRejectedValue(notHeld());
      const { el } = await mountApp(
        onPhone({
          getDeviceEquipment,
          pay,
          getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await settled(el);
      await pressTake(el);
      expect(bottom(el)).toBe(shownFirst());

      // The re-reads still show the phone holding the reader, so the waiter can press again.
      await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el), holding(), line);
      // The waiter closes the row; the next refusal opens it again and reads the equipment again.
      row(el).hide();
      await expect.poll(() => devicesOpen(el)).toBe(false);
      await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el), holding(), line);
      expect(pay).toHaveBeenCalledTimes(3);
    },
  );

  const unknownBackgrounds = new Map<string, string>();
  it.each(["light", "dark"] as const)(
    "looks right, the presented sheet's refusal after a card that got no answer, %s at 390 px",
    async (theme) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(390, 900);
      try {
        expect(window.innerWidth).toBe(390);
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const pay = vi.fn().mockResolvedValueOnce({ outcome: "timeout" });
        pay.mockRejectedValue(notHeld());
        setApi(
          stubApi(
            onPhone(
              {
                getDeviceEquipment,
                pay,
                getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
              },
              { locale: "es-ES" },
            ),
          ),
        );
        const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
        const order = await openPhoneTable(el);
        await pressPaySheet(el, order);
        await settled(el);
        await pressTake(el);
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        await pressTake(el);
        expect(currentLocale()).toBe("es-ES");
        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held_unknown"));
        const panel = presented(el)!
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        unknownBackgrounds.set(theme, background);
        if (theme === "dark") expect(background).not.toBe(unknownBackgrounds.get("light"));
        const shot = `__screenshots__/look/a796-reader-refused-unknown-${theme}-390`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-reader-refused-unknown-${theme}-390.png`,
        });
        const box = panel.getBoundingClientRect();
        const rowBox = row(el).getBoundingClientRect();
        await commands.writeFile(
          `src/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            panelWidth: box.width,
            rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
            background,
          }),
        );
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it("on the presented path, a send that got no answer after the order was left still marks the bill", async () => {
    const answers: ((error: unknown) => void)[] = [];
    const pay = vi
      .fn()
      .mockImplementationOnce(
        (_req, options?: { onSubmission?: (id: string) => void }) =>
          new Promise((_resolve, reject) => {
            options?.onSubmission?.("sub-1");
            answers.push(reject);
          }),
      )
      .mockRejectedValue(notHeld());
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment,
        pay,
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await settled(el);
    presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await flush(el);
    expect(answers).toHaveLength(1);
    const app = el as unknown as { activeTabId?: string };
    const billId = app.activeTabId;
    app.activeTabId = "elsewhere";
    answers[0]!(new TypeError("Failed to fetch"));
    await flush(el);
    app.activeTabId = billId;
    await flush(el);
    if (presented(el) === null) await pressPaySheet(el, order);
    await settled(el);

    await expectUnknownRefusal(
      el,
      getDeviceEquipment,
      () => pressTake(el),
      takenByMarc,
      t("deferred_close.payment_unconfirmed"),
    );
    expect(pay).toHaveBeenCalledTimes(2);
  });

  /** A card request and two checks that get no answer, leaving the dialog locked on Check again. */
  async function billUnanswered(overrides: Record<string, unknown> = {}) {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue(notHeld());
    const opened = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
      ...overrides,
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      opened.charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * 3);
    } finally {
      vi.useRealTimers();
    }
    await settled(opened.el);
    expectReaderChecks(api, 2);
    expect(bottom(opened.el)).toBe(t("bill_pay.unconfirmed"));
    return { ...opened, takeBillPayment };
  }

  async function checkAgainRefused(el: TillApp): Promise<void> {
    await press(el, "[data-pay-confirm]");
    await settled(el);
    expectReaderChecks(api, 3);
    expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
  }

  async function closeMissingCharge(el: TillApp, checks: number) {
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(notCharged());
    vi.mocked(api.checkBillReaderPayment).mockRejectedValueOnce({ code: "not_received" });
    await press(el, "[data-pay-confirm]");
    await settled(el);
    expectReaderChecks(api, checks + 1);
    expect(bottom(el)).toBe(t("bill_pay.not_received"));
  }

  it("on the presented path, Pay after a bill payment on that bill got no answer opens that payment locked on Check again, and charges nothing", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const { el, order } = await billUnanswered({ getPartyBills, pay });
    getPartyBills.mockResolvedValue([billOf({ status: "placed" })]);
    await closeBillPay(el);
    order.dispatchEvent(
      new CustomEvent("pay-presented", {
        detail: { workingOrderId: billOf().workingOrderId },
        bubbles: true,
        composed: true,
      }),
    );
    await settled(el);

    expect(presented(el)).toBeNull();
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(pay).not.toHaveBeenCalled();
  });

  it("a refused Check keeps presented Pay locked until the box closes the missing payment", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const { el, order } = await billUnanswered({ getPartyBills, pay });
    await checkAgainRefused(el);
    await presentAfterBill(el, order, getPartyBills);
    expect(presented(el)).toBeNull();
    expect(pay).not.toHaveBeenCalled();
    await closeMissingCharge(el, 3);
    await presentAfterBill(el, order, getPartyBills);
    expect(presented(el)).not.toBeNull();
    expect(pay).not.toHaveBeenCalled();
  });

  it("a fresh Charge after a refused Check waits for closure and uses a new key", async () => {
    const { el } = await billUnanswered();
    await checkAgainRefused(el);
    await closeMissingCharge(el, 3);
    await readyBillCharge(el);
    await takeBillPaymentFromDialog(el);
    await settled(el);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
  });

  it("a refused automatic Check leaves Charge locked until the box closes the missing payment", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue(notHeld());
    const { el, getDeviceEquipment, charge } = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expectReaderChecks(api, 1);
    expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
    await closeMissingCharge(el, 1);
    await readyBillCharge(el);
    getDeviceEquipment.mockResolvedValue(takenByMarc);
    await takeBillPaymentFromDialog(el);
    await settled(el);
    expect(sent()).toHaveLength(2);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
  });

  it("on the bill path, a cash payment that got no answer does not stop a later card's refusal saying nothing was charged", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        takenOf(
          { method: "cash", entry: null, applied: "40.00", tendered: "40.00", change: "0.00" },
          { received: "40.00", outstanding: "80.00" },
        ),
      )
      .mockRejectedValue(notHeld());
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const previewBillPayment = vi.fn(async (_id, ask: BillPaymentAsk) =>
      ask.method === "cash"
        ? cash("40.00", "0.00")
        : { ...wholeCard, applied: "40.00", charged: "40.00" },
    );
    const { el } = await mountApp(
      onPhone({ getDeviceEquipment, previewBillPayment, takeBillPayment }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await expect.poll(() => inDialog(el, "[data-pay-own-receipt]")).not.toBeNull();
    await answerOwnReceipt(el, "no");
    await choosePayMethod(el, "cash");
    await type(el, "tendered", "40");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * 3);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
    await press(el, "[data-pay-confirm]");
    await flush(el);
    expect(sent()).toHaveLength(4);
    expect(sent()[3]!.submissionId).toBe(sent()[0]!.submissionId);
    expect(paidScreen(el)).not.toBeNull();
    await press(el, "[data-pay-next]");
    await choosePayMethod(el, "card");
    getDeviceEquipment.mockResolvedValue(takenByMarc);

    await takeBillPaymentFromDialog(el);
    await settled(el);

    expect(sent()).toHaveLength(5);
    expect(devicesOpen(el)).toBe(true);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
  });

  /** Closes the bill's payment sheet and opens the presented sheet on the same bill. */
  async function presentAfterBill(
    el: TillApp,
    order: HTMLElement,
    getPartyBills: Mock,
  ): Promise<void> {
    getPartyBills.mockResolvedValue([billOf({ status: "placed" })]);
    await closeBillPay(el);
    order.dispatchEvent(
      new CustomEvent("pay-presented", {
        detail: { workingOrderId: billOf().workingOrderId },
        bubbles: true,
        composed: true,
      }),
    );
    await settled(el);
  }

  it("on the presented path, reader.not_found on Check blocks Take until the box closes the missing payment", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue({ code: "reader.not_found", params: { id: READER_ID }, status: 400 });
    const { el, order, charge } = await billReadyToCharge({
      getPartyBills,
      pay,
      ...readerReplies(takeBillPayment),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expectReaderChecks(api, 1);
    await presentAfterBill(el, order, getPartyBills);

    expect(presented(el)).toBeNull();
    expect(pay).not.toHaveBeenCalled();
    await closeMissingCharge(el, 1);
    await presentAfterBill(el, order, getPartyBills);
    expect(presented(el)).not.toBeNull();
    expect(pay).not.toHaveBeenCalled();
  });

  it("on the presented path, a press refused reader.not_held after a bill-path card answered timeout never says nothing was charged", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const takeBillPayment = vi.fn().mockResolvedValue({
      ...takenOf(
        { method: "card", entry: "reader", applied: "120.00", state: "pending", change: null },
        { reserved: "120.00", outstanding: "0.00" },
      ),
      outcome: "timeout",
    });
    const { el, order, getDeviceEquipment } = await billReadyToCharge({
      getPartyBills,
      pay,
      takeBillPayment,
    });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    await presentAfterBill(el, order, getPartyBills);

    await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el));
    expect(pay).toHaveBeenCalledOnce();
  });

  it.each([
    {
      code: "server.internal",
      status: 503,
      held: true,
      refusal: "bill_pay.reader_not_held",
    },
    {
      code: "reader.not_found",
      status: 404,
      held: false,
      refusal: "bill_pay.reader_not_held",
    },
  ] as const)(
    "on the bill path, a reader refusal after an earlier $status answer preserves what is known of the charge",
    async ({ code, status, held, refusal }) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code, status })
        .mockRejectedValue(notHeld());
      const { el, getDeviceEquipment } = await billReadyToCharge({
        ...readerReplies(takeBillPayment),
      });
      await takeBillPaymentFromDialog(el);
      await settled(el);
      if (held) {
        expect(dialog(el)!.confirmationLocked).toBe(true);
        expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
      } else {
        expect(dialog(el)!.confirmationLocked).toBe(false);
      }
      if (held) {
        await press(el, "[data-pay-confirm]");
        expectReaderChecks(api, 1);
      } else await takeBillPaymentFromDialog(el);
      await settled(el);
      if (held) {
        expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
        await closeMissingCharge(el, 1);
      } else expect(bottom(el)).toBe(t("bill_pay.not_checked"));
      await readyBillCharge(el);
      getDeviceEquipment.mockResolvedValue(takenByMarc);

      await takeBillPaymentFromDialog(el);
      await settled(el);

      const ids = sent().map((request) => request.submissionId);
      expect(ids).toHaveLength(held ? 2 : 3);
      if (!held) expect(ids[1]).toBe(ids[0]);
      expect(ids.at(-1)).not.toBe(ids[0]);
      expect(devicesOpen(el)).toBe(true);
      expect(field(el, "cardReaderId").error).toBe(t(refusal));
    },
  );

  describe("a printer that cannot print now", () => {
    const off = (selection: "item" | "default"): RoleEquipment =>
      selection === "item"
        ? roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [UNAVAILABLE_BAR_PRINTER, TERRACE_PRINTER])
        : {
            ...roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [
              UNAVAILABLE_BAR_PRINTER,
              TERRACE_PRINTER,
            ]),
            selection: "default",
            chosenId: null,
            chosen: null,
            default: UNAVAILABLE_BAR_PRINTER,
          };
    const switchedOffLine = (): string =>
      t("pay_equipment.printer_switched_off").replace("{item}", "Barra");

    async function onForm(receipt: RoleEquipment) {
      const { el } = await mountApp(
        onPhone({ getDeviceEquipment: vi.fn().mockResolvedValue(holding(receipt)) }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await readyBillCharge(el);
      await settled(el);
      return el;
    }
    const continueDisabled = (el: TillApp) =>
      (paymentStart(el) as HTMLElement & { disabled: boolean }).disabled;
    async function takeCard(el: TillApp): Promise<void> {
      await takeBillPaymentFromDialog(el);
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "card", entry: "reader", readerId: "r2" });
    }

    it.each([
      ["chosen and switched off", off("item"), switchedOffLine],
      ["the default, switched off", off("default"), switchedOffLine],
      [
        "listed with none set",
        roleOf("receipt", null, [BAR_PRINTER, TERRACE_PRINTER]),
        (): undefined => undefined,
      ],
    ] as const)(
      "a printer %s marks the device button and warns in the picker only if switched off; Charge stays enabled and the card is sent",
      async (_how, receipt, warning) => {
        const el = await onForm(receipt);

        expect(deviceSheetOpen(el)).toBe(false);
        expect(
          deviceSheet(el)!.shadowRoot!.querySelector(
            _how === "listed with none set" ? "[data-printer-off]" : "[data-device-sheet-badge]",
          ),
        ).not.toBeNull();
        expect(field(el, "receiptPrinterId").value).toBe("");
        expect(printerWarning(el)).toBe(warning());
        expect(continueDisabled(el)).toBe(false);
        await takeCard(el);
      },
    );

    it("a printer the server forgot falls back to the profile's default: picker closed until opened, and the card is sent", async () => {
      const el = await onForm({
        ...roleOf("receipt", TERRACE_PRINTER, [TERRACE_PRINTER]),
        selection: "default",
        chosenId: null,
        chosen: null,
        default: TERRACE_PRINTER,
      });

      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);
      expect(field(el, "receiptPrinterId").value).toBe(TERRACE_PRINTER.id);
      expect(printerWarning(el)).toBeUndefined();
      await takeCard(el);
    });

    it("a profile with no receipt printer has an empty printer picker and can send the card", async () => {
      const el = await onForm(roleOf("receipt", null, []));

      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);
      expect(field(el, "receiptPrinterId")).toBeNull();
      expect(printerWarning(el)).toBeUndefined();
      await takeCard(el);
    });

    it("the presented sheet shows the switched-off printer's warning and still takes the card", async () => {
      const pay = vi
        .fn()
        .mockResolvedValue({ outcome: "captured", ticket: invoiceOf("120.00", "F2") });
      const { el } = await mountApp(
        onPhone({
          getDeviceEquipment: vi.fn().mockResolvedValue(holding(off("item"))),
          pay,
          getPartyBills: vi
            .fn()
            .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await settled(el);

      expect(devicesOpen(el)).toBe(false);
      expect(deviceSheet(el)!.badge).toBe(true);
      const equipment = await openDeviceSheet(el);
      expect(printerWarning(el)).toBe(switchedOffLine());
      equipment.hide();
      await expect.poll(() => devicesOpen(el)).toBe(false);
      const take = presented(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-quiet-pay-card]",
      )!;
      expect(take.disabled).toBe(false);
      take.click();
      await flush(el);
      expect(pay).toHaveBeenCalledOnce();
    });
  });
});

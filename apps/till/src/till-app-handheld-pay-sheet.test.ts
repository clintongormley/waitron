import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { formatEquipmentCode } from "@waitron/shared";
import type { WtCombobox } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { DeviceEquipment, EquipmentChange, EquipmentItem } from "./api/device-session-api.js";
import { FakeNdefReader, installNfc, PRINTER_ID, READER_ID } from "../test/equipment-nfc.js";
import { cameraFilming, cameraShowing } from "@waitron/ui/test/qr-camera.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  BAR_PRINTER,
  billOf,
  dialog,
  closeBillPay,
  emit,
  equipmentItem,
  SECOND_READER,
  lock,
  money,
  paymentOf,
  roleOf,
  shell,
  tableOrder,
  flush,
  inDialog,
  paymentStart,
  deviceSheet,
  deviceSheetOpen,
  openDeviceSheet,
  choosePayMethod,
  choosePayWay,
  takeBillPaymentFromDialog,
  readyBillCharge,
  takenOf,
  text,
  type,
} from "../test/bill-pay-app.js";
import {
  paidSentence,
  onPhone,
  openPhoneTable,
  pressPaySheet,
  THIRD_READER,
  FOURTH_READER,
  presented,
  continueButton,
  rowSummary,
  nfcReader,
  mountApp,
  sent,
} from "../test/handheld-pay-app.js";

describe("till-app: a pick from the sheet", () => {
  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER, FOURTH_READER]),
      ],
    };
  }

  /** Each request waits until its own `answer` is called. */
  function heldPicks() {
    const answers: Array<() => void> = [];
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise<DeviceEquipment>((resolve) => {
          const id = typeof change.selection === "object" ? change.selection.id : "";
          const chosen = [SECOND_READER, THIRD_READER, FOURTH_READER].find(
            (each) => each.id === id,
          )!;
          answers.push(() => resolve(readers(chosen)));
        }),
    );
    return { setDeviceEquipment, answers };
  }

  const row = deviceSheet;
  async function savingNote(el: TillApp): Promise<string> {
    await dialog(el)!.updateComplete;
    await row(el)!.updateComplete;
    return text(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]'));
  }

  async function openRow(el: TillApp): Promise<void> {
    await openDeviceSheet(el);
  }

  async function pickReader(el: TillApp, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function phoneSheet(overrides: Record<string, unknown>) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    expect(continueButton(el).disabled).toBe(false);
    return el;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Card reader carries no required mark while a card is the way of paying", async () => {
    const el = await phoneSheet({});
    await openDeviceSheet(el);
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.required).toBe(false);
  });

  it("a reader pick saves through Equipment and holds Continue until it is answered", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      role: "card_terminal",
      selection: { id: READER_ID },
      via: "list",
      takeOver: false,
    });
    expect(continueButton(el).disabled).toBe(true);
    await row(el)!.updateComplete;
    expect(text(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]'))).toBe(
      t("pay_equipment.saving"),
    );

    answers[0]!();
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    await row(el)!.updateComplete;
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
    expect(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]')).toBeNull();
  });

  it("two picks out at once hold Continue until the second is answered", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");
    await pickReader(el, "Lector 4");
    answers[0]!();
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));

    expect(continueButton(el).disabled).toBe(true);
    answers[1]!();
    await flush(el);
    expect(continueButton(el).disabled).toBe(false);
  });

  it("an NFC tap still out holds Continue too", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(continueButton(el).disabled).toBe(true);

    answers[0]!();
    await flush(el);
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a tap queued, then a logout and a sign-in again, leaves Continue enabled", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });
    await pickReader(el, "Lector 3");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    emit(shell(el), "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    answers[0]!();
    await flush(el);

    // The tap's session has ended, so it is dropped unsent and stops counting.
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a locked confirmation's Check again is not held while an NFC tap is out", async () => {
    installNfc();
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { setDeviceEquipment } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment, takeBillPayment });
    await takeBillPaymentFromDialog(el);
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await expect.poll(() => dialog(el)!.busy, { timeout: 10_000 }).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(true);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);

    expect(dialog(el)!.equipmentBusy).toBe(true);
    const confirm = inDialog(el, "[data-pay-confirm]")!;
    expect(text(confirm)).toBe(t("bill_pay.recheck"));
    expect(confirm.disabled).toBe(false);
  });

  it("a pick answered after a read overtook it holds charging until the read after it lands", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    await pickReader(el, "Lector 3");
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);
    expect(reads).toHaveLength(1);

    reads[0]!(readers(SECOND_READER));
    await flush(el);
    answers[0]!();
    await flush(el);

    expect(reads).toHaveLength(2);
    expect(continueButton(el).disabled).toBe(true);
    expect(await savingNote(el)).toBe(t("pay_equipment.saving"));
    reads[1]!(readers(THIRD_READER));
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    expect(await savingNote(el)).toBe("");
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
  });

  it("the saving hint clears once every change and read has ended, whichever ends last", async () => {
    installNfc();
    const changes: Array<{ fail: (error: unknown) => void }> = [];
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((_resolve, reject) => {
          changes.push({ fail: reject });
        }),
    );
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );

    await pickReader(el, "Lector 3");
    changes[0]!.fail({ status: 409, code: "device.equipment_held" });
    await flush(el);
    expect(reads).toHaveLength(1);
    (await nfcReader()).read(`waitron-equipment:reader:${FOURTH_READER.id}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    reads[0]!(readers(SECOND_READER));
    await flush(el);
    expect(continueButton(el).disabled).toBe(true);
    changes[1]!.fail({ status: 403, code: "permission.denied" });
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    expect(await savingNote(el)).toBe("");
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe("r2");
  });

  it("a read after an overtaken pick that never answers is cut off, and lifts the hold", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    await pickReader(el, "Lector 3");
    getDeviceEquipment.mockImplementation(
      (options?: { signal?: AbortSignal }) =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          reads.push(resolve);
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);
    reads[0]!(readers(SECOND_READER));
    await flush(el);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      answers[0]!();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(reads).toHaveLength(2);
      expect(continueButton(el).disabled).toBe(true);
      expect(await savingNote(el)).toBe(t("pay_equipment.saving"));

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      await el.updateComplete;
      await dialog(el)!.updateComplete;
      expect(continueButton(el).disabled).toBe(false);
      expect(await savingNote(el)).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("picking the stored reader again while another pick is saving sends it and ends on it", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");
    await pickReader(el, "Lector 2");
    answers[0]!();
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    answers[1]!();
    await flush(el);

    expect(setDeviceEquipment.mock.calls[1]![0]).toMatchObject({ selection: { id: "r2" } });
    await row(el)!.updateComplete;
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe("r2");
  });

  it("Charge is held while an equipment change is out, and enabled after", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });
    await readyBillCharge(el);
    const take = () => inDialog(el, "[data-quiet-pay-card]")!;
    expect(take().disabled).toBe(false);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(take().disabled).toBe(true);

    answers[0]!();
    await flush(el);
    expect(take().disabled).toBe(false);
  });
});

describe("till-app: a pick from the sheet that fails", () => {
  const KITCHEN_PRINTER = equipmentItem("p2", "Cocina");

  function equipmentOf(reader: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER, KITCHEN_PRINTER]),
        roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER, FOURTH_READER]),
      ],
    };
  }

  const row = deviceSheet;
  async function field(el: TillApp, name: string): Promise<WtCombobox> {
    await dialog(el)!.updateComplete;
    await row(el)!.updateComplete;
    return row(el)!.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;
  }

  async function openRow(el: TillApp): Promise<void> {
    await openDeviceSheet(el);
  }

  async function pick(el: TillApp, name: string, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = await field(el, name);
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function phoneSheet(overrides: Record<string, unknown>) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER)),
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return el;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("a refused reader pick leaves the field on the stored reader and says why under it", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "reader.payment_in_progress", status: 409 });
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe("r2");
    expect(reader.error).toBe(codeMessage("reader.payment_in_progress"));
    expect((await field(el, "receiptPrinterId")).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a refused printer pick says why under the printer field", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "receiptPrinterId", "Cocina");

    const printer = await field(el, "receiptPrinterId");
    expect(printer.value).toBe("p1");
    expect(printer.error).toBe(codeMessage("device.binding_invalid"));
    expect((await field(el, "cardReaderId")).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a scanned sticker for the reader replaces an earlier pick's refusal under the field", async () => {
    const camera = cameraShowing(null);
    try {
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
      const setDeviceEquipment = vi
        .fn()
        .mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 })
        .mockResolvedValueOnce(equipmentOf(THIRD_READER));
      const el = await phoneSheet({ setDeviceEquipment });
      await pick(el, "cardReaderId", "Lector 4");
      expect((await field(el, "cardReaderId")).error).toBe(
        codeMessage("reader.payment_in_progress"),
      );

      camera.show(formatEquipmentCode("reader", READER_ID));
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2), {
        timeout: 10_000,
      });
      await flush(el);

      const reader = await field(el, "cardReaderId");
      expect(reader.value).toBe(READER_ID);
      expect(reader.error).toBe("");
    } finally {
      camera.stop();
    }
  });

  it("a pick refused only after an NFC tap for the reader was made shows no refusal", async () => {
    installNfc();
    let refuse!: () => void;
    const setDeviceEquipment = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          refuse = () => reject({ code: "reader.payment_in_progress", status: 409 });
        }),
      )
      .mockResolvedValueOnce(equipmentOf(THIRD_READER));
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "cardReaderId", "Lector 4");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    refuse();
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    await flush(el);

    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe(READER_ID);
    expect(reader.error).toBe("");
  });

  it("a pick with no answer reads the equipment again, shows what it says, and says it was not saved", async () => {
    const setDeviceEquipment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    const readsBefore = getDeviceEquipment.mock.calls.length;
    getDeviceEquipment.mockResolvedValue(equipmentOf(FOURTH_READER));

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe(FOURTH_READER.id);
    expect(reader.error).toBe(t("pay_equipment.not_saved"));
    expect(continueButton(el).disabled).toBe(false);
  });

  it("an earlier pick's refusal is not shown once a later pick of that field has saved", async () => {
    const answers: Array<{ ok: (equipment: DeviceEquipment) => void; fail: (e: unknown) => void }> =
      [];
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          answers.push({ ok: resolve, fail: reject });
        }),
    );
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "receiptPrinterId", "Cocina");
    await pick(el, "receiptPrinterId", "Barra");
    answers[0]!.fail({ code: "device.binding_invalid", status: 400 });
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    answers[1]!.ok(equipmentOf(SECOND_READER));
    await flush(el);

    const printer = await field(el, "receiptPrinterId");
    expect(printer.value).toBe("p1");
    expect(printer.error).toBe("");
  });

  it("the next pick of that field clears its message", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 })
      .mockImplementation(() => new Promise<DeviceEquipment>(() => {}));
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);
    expect((await field(el, "cardReaderId")).error).not.toBe("");
    await pick(el, "cardReaderId", "Lector 3");
    expect((await field(el, "cardReaderId")).error).toBe("");
  });

  it("closing the sheet clears a field's message", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "receiptPrinterId", "Cocina");
    expect((await field(el, "receiptPrinterId")).error).not.toBe("");

    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);

    expect((await field(el, "receiptPrinterId")).error).toBe("");
  });

  it("a refusal that answers after the sheet closed is not shown when it opens again", async () => {
    let refuse: (error: unknown) => void = () => {};
    const setDeviceEquipment = vi.fn(
      () => new Promise<DeviceEquipment>((_resolve, reject) => (refuse = reject)),
    );
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "receiptPrinterId", "Cocina");
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));

    refuse({ code: "device.binding_invalid", status: 400 });
    await flush(el);
    await openRow(el);

    expect((await field(el, "receiptPrinterId")).error).toBe("");
  });

  it("a pick, an NFC tap, a logout, the pick answered and a sign-in leave no saving hint", async () => {
    installNfc();
    let answer: () => void = () => {};
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>(
          (resolve) => (answer = () => resolve(equipmentOf(THIRD_READER))),
        ),
    );
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "cardReaderId", "Lector 3");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    emit(shell(el), "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    answer();
    await flush(el);
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await openRow(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect((await field(el, "cardReaderId")).hint).toBe("");
    expect(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]')).toBeNull();
  });
});

describe("till-app: a sticker scanned from the sheet", () => {
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });

  function equipmentOf(reader: EquipmentItem, printer: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", printer, [BAR_PRINTER, PORTABLE]),
        roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  let filming: { stop: () => void } | undefined;
  afterEach(() => {
    filming?.stop();
    filming = undefined;
    vi.restoreAllMocks();
  });

  function film(text: string): void {
    const camera = cameraFilming(text);
    filming = camera;
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
  }

  async function scanFromSheet(
    setDeviceEquipment: unknown,
  ): Promise<{ el: TillApp; before: string }> {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const before = await rowSummary(el);
    await openDeviceSheet(el);
    return { el, before };
  }

  it("a reader's sticker is sent as a scan, and the device sheet then names the reader", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
    await flush(el);
    expect(deviceSheet(el)!.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a reader's sticker's notice shows inside the sheet, not in the toast beneath it", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(text(deviceSheet(el)!.shadowRoot!.querySelector("[data-pay-notice]"))).toBe(
      t("equipment.picked_up").replace("{item}", "Lector 3"),
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-nfc-notice]")!.open,
    ).toBe(false);
  });

  it("a reader's sticker still out holds Continue", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>(
          (resolve) => (answer = () => resolve(equipmentOf(THIRD_READER, BAR_PRINTER))),
        ),
    );
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(paymentStart(el)!.disabled).toBe(true);

    answer();
    await flush(el);
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("a printer's sticker is sent as a printer scan", async () => {
    film(formatEquipmentCode("printer", PRINTER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, PORTABLE));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "printer",
      selection: { id: PRINTER_ID },
      via: "scan",
    });
    await flush(el);
    expect(await rowSummary(el)).toContain("Portable printer");
  });

  it("a reader's sticker scanned from the presented bill's sheet is sent the same way", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        setDeviceEquipment,
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    const sheet = await openDeviceSheet(el);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
    await flush(el);
    expect(sheet.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a printer's sticker refused changes nothing on the device sheet", async () => {
    film(formatEquipmentCode("printer", PRINTER_ID));
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const { el, before } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(before).toContain("Barra");
    expect(await rowSummary(el)).toBe(before);
  });
});

describe("till-app: Pay's device sheet on a phone", () => {
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });
  const equipmentOf = (reader: EquipmentItem, printer: EquipmentItem): DeviceEquipment => ({
    roles: [
      roleOf("receipt", printer, [BAR_PRINTER, PORTABLE]),
      roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER]),
    ],
  });

  let camera: ReturnType<typeof cameraShowing> | undefined;
  afterEach(() => {
    camera?.stop();
    camera = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function phonePay(overrides: Record<string, unknown> = {}) {
    const setDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOf(THIRD_READER, BAR_PRINTER))
      .mockResolvedValue(equipmentOf(THIRD_READER, PORTABLE));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        setDeviceEquipment,
        ...overrides,
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    return { el, setDeviceEquipment };
  }

  it("draws the device button in place of the folded row, with the sheet closed", async () => {
    const { el } = await phonePay();

    expect(deviceSheet(el)).not.toBeNull();
    expect(inDialog(el, "till-pay-equipment")).toBeNull();
    expect(deviceSheetOpen(el)).toBe(false);
  });

  it.each([
    ["working", true],
    ["failed to start", false],
  ] as const)("offers NFC in the sheet's hint only while NFC is %s", async (_, working) => {
    installNfc("granted");
    if (!working)
      FakeNdefReader.scanResult = () =>
        Promise.reject(new DOMException("unavailable", "NotReadableError"));
    const { el } = await phonePay();
    await flush(el);

    const hint = text(deviceSheet(el)!.shadowRoot!.querySelector("[data-device-sheet-hint]"));
    expect(hint.includes(t("device_sheet.hint_nfc"))).toBe(working);
  });

  it("a printer's sticker clears a refusal left under Payment slip printer", async () => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const withSlip = (printer: EquipmentItem) => {
      const equipment = equipmentOf(SECOND_READER, printer);
      equipment.roles.push(roleOf("payment_slip", printer, [BAR_PRINTER, PORTABLE]));
      return equipment;
    };
    const { el } = await phonePay({
      getDeviceEquipment: vi.fn().mockResolvedValue(withSlip(BAR_PRINTER)),
      setDeviceEquipment: vi
        .fn()
        .mockRejectedValueOnce({ code: "device.binding_invalid", status: 400 })
        .mockResolvedValueOnce(withSlip(PORTABLE)),
    });
    const sheet = await openDeviceSheet(el);
    const slip = () =>
      sheet.shadowRoot!.querySelector<WtCombobox>('[name="paymentSlipPrinterId"]')!;
    await userEvent.click(slip().shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!);
    const options = [...slip().shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    await userEvent.click(options.find((option) => text(option).includes("Portable printer"))!);
    await vi.waitFor(() => expect(slip().error).not.toBe(""));

    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await vi.waitFor(() => expect(slip().value).toBe(PRINTER_ID), { timeout: 10_000 });
    expect(slip().error).toBe("");
  });

  const SLIP_ONLY = equipmentItem("p3", "Slip printer");
  it.each([
    ["not listed under Payment slip printer", [BAR_PRINTER, SLIP_ONLY]],
    [
      "listed under Payment slip printer but set only as receipt printer",
      [BAR_PRINTER, PORTABLE, SLIP_ONLY],
    ],
  ])("a sticker for a printer %s keeps a slip pick's refusal", async (_, slipChoices) => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const withSlip = (printer: EquipmentItem) => {
      const equipment = equipmentOf(SECOND_READER, printer);
      equipment.roles.push(roleOf("payment_slip", BAR_PRINTER, slipChoices));
      return equipment;
    };
    let refuse!: (reason: unknown) => void;
    const { el } = await phonePay({
      getDeviceEquipment: vi.fn().mockResolvedValue(withSlip(BAR_PRINTER)),
      setDeviceEquipment: vi
        .fn()
        .mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
        .mockResolvedValueOnce(withSlip(PORTABLE)),
    });
    const sheet = await openDeviceSheet(el);
    const field = (name: string) =>
      sheet.shadowRoot!.querySelector<WtCombobox>(`[name="${name}"]`)!;
    const slip = () => field("paymentSlipPrinterId");
    await userEvent.click(slip().shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!);
    const options = [...slip().shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    await userEvent.click(options.find((option) => text(option).includes("Slip printer"))!);
    const scanned = new Promise((resolve) => el.addEventListener("pay-equipment-sticker", resolve));

    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await scanned;
    refuse({ code: "device.binding_invalid", status: 400 });
    await vi.waitFor(() => expect(field("receiptPrinterId").value).toBe(PRINTER_ID), {
      timeout: 10_000,
    });
    expect(slip().value).toBe(BAR_PRINTER.id);
    expect(slip().error).not.toBe("");
  });

  it("two stickers in a row send two scan choices and leave the camera on", async () => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const { el, setDeviceEquipment } = await phonePay();
    const sheet = await openDeviceSheet(el);

    camera.show(formatEquipmentCode("reader", READER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1), {
      timeout: 10_000,
    });
    await flush(el);
    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2), {
      timeout: 10_000,
    });
    await flush(el);

    expect(setDeviceEquipment.mock.calls.map(([change]) => change)).toEqual([
      { kind: "reader", selection: { id: READER_ID }, via: "scan" },
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
    expect(deviceSheetOpen(el)).toBe(true);
    expect(sheet.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
  });
});

describe("till-app: a sticker's notice inside the sheet", () => {
  const pickedUp = (name: string) => t("equipment.picked_up").replace("{item}", name);

  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  const toast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-nfc-notice]")!;

  beforeEach(() => {
    installNfc();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function phoneSheet(overrides: Record<string, unknown> = {}) {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        setDeviceEquipment,
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return { el, order, setDeviceEquipment };
  }

  async function tap(el: TillApp, id = READER_ID): Promise<FakeNdefReader> {
    const nfc = await nfcReader();
    nfc.read(`waitron-equipment:reader:${id}`);
    await flush(el);
    return nfc;
  }

  it("a tap with the pay sheet open changes its row, its drop-downs and its charge button, and leaves the listener running", async () => {
    const { el, setDeviceEquipment } = await phoneSheet();
    const nfc = await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    expect(inDialog(el, "[data-pay-notice]")!.getAttribute("role")).toBe("status");
    expect(toast(el).open).toBe(false);
    expect(await rowSummary(el)).toContain("Lector 3");
    expect(deviceSheetOpen(el)).toBe(false);
    const combobox = deviceSheet(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
    const charge = await readyBillCharge(el);
    expect(text(charge)).toBe(`Charge ${money("120.00")}`);
    expect(sent()).toEqual([]);

    expect(nfc.signal!.aborted).toBe(false);
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
  });

  it("a tap on Pay makes Charge send the tapped reader", async () => {
    const { el } = await phoneSheet();
    await readyBillCharge(el);
    expect(await rowSummary(el)).toContain("Lector 2");

    await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    expect(await rowSummary(el)).toContain("Lector 3");
    expect(toast(el).open).toBe(false);
    await takeBillPaymentFromDialog(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ method: "card", entry: "reader", readerId: READER_ID });
  });

  it("the payment taken names the reader it was sent to, not one tapped while it was out", async () => {
    let answer!: (value: unknown) => void;
    const held = new Promise((resolve) => (answer = resolve));
    const { el } = await phoneSheet({ takeBillPayment: vi.fn(() => held) });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    expect(sent()[0]).toMatchObject({ readerId: "r2" });

    await tap(el);
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    const payment = paymentOf({
      method: "card",
      entry: "reader",
      applied: "40.00",
      tendered: null,
      change: null,
    });
    answer(takenOf(payment, { received: "40.00", outstanding: "80.00", payments: [payment] }));

    await vi.waitFor(() =>
      expect(paidSentence(el)).toBe(
        t("bill_pay.taken_on_reader")
          .replace("{amount}", money("40.00"))
          .replace("{reader}", "Lector\u00a02"),
      ),
    );
  });

  it("a refused tap says why in the sheet, as an alert", async () => {
    const { el } = await phoneSheet({
      setDeviceEquipment: vi.fn().mockRejectedValue({ code: "device.equipment_held", status: 409 }),
    });
    await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(codeMessage("device.equipment_held")),
    );
    expect(inDialog(el, ".form-message[role=alert] [data-pay-notice]")).not.toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("closing the sheet clears its notice, so the toast does not show it afterwards", async () => {
    const { el } = await phoneSheet();
    await tap(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-notice]")).not.toBeNull());

    await closeBillPay(el);

    expect(dialog(el)).toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("a printer picked up for payment slips only says so in the sheet", async () => {
    const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });
    const slips = (chosen: EquipmentItem | null): DeviceEquipment => ({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("payment_slip", chosen, [BAR_PRINTER, PORTABLE]),
        roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER]),
      ],
    });
    const { el } = await phoneSheet({
      getDeviceEquipment: vi.fn().mockResolvedValue(slips(null)),
      setDeviceEquipment: vi.fn().mockResolvedValue(slips(PORTABLE)),
    });
    (await nfcReader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
    await flush(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(
        t("equipment.picked_up_slip_only").replace("{item}", "Portable printer"),
      ),
    );
    expect(toast(el).open).toBe(false);
  });

  it("a notice from before the sheet opened is not shown in it, and the next tap is", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await tap(el);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));

    await pressPaySheet(el, order);

    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-pay-notice]")).toBeNull();
    expect(toast(el).open).toBe(false);
    await tap(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
  });

  it("a tap on a presented bill's locked sheet shows above its buttons", async () => {
    const { el, order } = await phoneSheet({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    emit(presented(el)!, "presented-pay", { method: "cash", tendered: "150.00" });
    await flush(el);
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;
    expect(presented(el)!.confirmation).toBeDefined();

    await tap(el);

    const line = () => presented(el)!.shadowRoot!.querySelector("[data-pay-notice]");
    await vi.waitFor(() => expect(text(line())).toBe(pickedUp("Lector 3")));
    const actions = presented(el)!.shadowRoot!.querySelector("wt-form-actions")!;
    expect(
      line()!.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(toast(el).open).toBe(false);
  });
});

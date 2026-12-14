import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatEquipmentCode } from "@waitron/shared";
import type { WtCombobox } from "@waitron/ui";
import { cameraFilming } from "@waitron/ui/test/qr-camera.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { READER_ID } from "../test/equipment-nfc.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { AllocationPreview, BillPaymentRequest } from "./api/payments-api.js";
import type { DeviceEquipment, EquipmentItem } from "./api/device-session-api.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { payReaderOf } from "./state/pay-equipment.js";
import {
  BAR_PRINTER,
  balanceOf,
  cardPaymentOf,
  cash,
  choosePayMethod,
  choosePayWay,
  closeBillPay,
  deviceSheet,
  deviceSheetOpen,
  dialog,
  emit,
  equipmentItem,
  flush,
  heldTable,
  inDialog,
  line,
  lock,
  openDeviceSheet,
  openTable,
  skipGuestBill,
  press,
  readyBillCharge,
  resetBillPayDrafts,
  roleOf,
  SECOND_READER,
  stubApi,
  takenOf,
  text,
  till,
  type,
  typeCash,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";

const THIRD_READER = equipmentItem(READER_ID, "Lector 3", { portable: true, provider: "sumup" });
const tillCapabilities = [
  "print-receipt",
  "integrated-card-payment",
  "take-cash",
] as CapabilityFlag[];
const wholeCard: AllocationPreview = {
  kind: "allocated",
  applied: "120.00",
  tip: "0.00",
  change: null,
  charged: "120.00",
};

function equipmentOf(reader: EquipmentItem | null): DeviceEquipment {
  return {
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER]),
    ],
  };
}

let api: TillApi;

function onTill(overrides: Record<string, unknown> = {}, tillOver: Record<string, unknown> = {}) {
  return {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: tillCapabilities,
      cardProvider: "sumup",
      ...tillOver,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER)),
    previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
    ...overrides,
  };
}

async function mountTill(overrides: Record<string, unknown> = {}) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api });
}

const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

async function openTablePay(el: TillApp): Promise<void> {
  const order = await openTable(el);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);
  await skipGuestBill(el);
}

const field = (el: TillApp, name: string) =>
  deviceSheet(el)!.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`);

async function pickReader(el: TillApp, label: string): Promise<void> {
  await openDeviceSheet(el);
  const combobox = field(el, "cardReaderId")!;
  await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await combobox.updateComplete;
  const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
    (each) => each.textContent!.trim().startsWith(label),
  );
  if (!option) throw new Error(`no option ${label}`);
  await userEvent.click(option);
  await flush(el);
}

beforeEach(async () => {
  setLocale("en");
  resetBillPayDrafts();
  await page.viewport(1280, 800);
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
});

describe("till-app: Pay's device sheet on a till at 1280 × 800", () => {
  it("Pay's Equipment button opens the device sheet, and Pay reads the equipment again", async () => {
    const overrides = onTill();
    const { el } = await mountTill(overrides);
    const order = await openTable(el);
    const readsBefore = overrides.getDeviceEquipment.mock.calls.length;
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);
    await skipGuestBill(el);

    expect(dialog(el)!.handheld).toBe(false);
    expect(overrides.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(deviceSheetOpen(el)).toBe(false);
    await openDeviceSheet(el);
    expect(deviceSheetOpen(el)).toBe(true);
    expect(text(field(el, "cardReaderId")!.shadowRoot!.querySelector(".trigger"))).toContain(
      "Lector 2",
    );
    expect(field(el, "receiptPrinterId")).not.toBeNull();
  });

  it("shows the reader dropdown with no ready reader when the profile takes cards on a reader", async () => {
    const { el } = await mountTill(
      onTill({ getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(null)) }),
    );
    await openTablePay(el);
    await openDeviceSheet(el);

    const reader = field(el, "cardReaderId");
    expect(reader).not.toBeNull();
    expect(reader!.value).toBe("");
  });

  it("shows no reader dropdown when the profile does not take cards on a reader", async () => {
    const { el } = await mountTill(
      onTill(
        { getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(null)) },
        { capabilities: ["print-receipt", "take-cash"] },
      ),
    );
    await openTablePay(el);
    await openDeviceSheet(el);

    expect(field(el, "cardReaderId")).toBeNull();
    expect(field(el, "receiptPrinterId")).not.toBeNull();
  });

  it("picks up the one free reader by itself when the till has none", async () => {
    const onlyReader: DeviceEquipment = {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER]),
      ],
    };
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(
      onTill({
        getDeviceEquipment: vi.fn().mockResolvedValue(onlyReader),
        setDeviceEquipment,
      }),
    );
    await openTablePay(el);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      role: "card_terminal",
      selection: { id: SECOND_READER.id },
      via: "list",
      takeOver: false,
    });
  });

  it("holds Charge while an equipment change is out, and enables it after", async () => {
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve) => {
          answer = () => resolve(equipmentOf(THIRD_READER));
        }),
    );
    const { el } = await mountTill(onTill({ setDeviceEquipment }));
    await openTablePay(el);
    const charge = await readyBillCharge(el);
    expect(charge.disabled).toBe(false);

    await pickReader(el, "Lector 3");
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(true);

    answer();
    await flush(el);
    expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(false);
    expect(sent()).toEqual([]);
  });

  describe("a sticker scanned from the sheet", () => {
    let filming: { stop: () => void } | undefined;
    afterEach(() => {
      filming?.stop();
      filming = undefined;
    });

    it("says Picked up inside the sheet, not in the toast beneath it", async () => {
      const camera = cameraFilming(formatEquipmentCode("reader", THIRD_READER.id));
      filming = camera;
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
      const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER));
      const { el } = await mountTill(onTill({ setDeviceEquipment }));
      await openTablePay(el);
      await openDeviceSheet(el);

      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), {
        timeout: 10_000,
      });
      await flush(el);
      expect(text(deviceSheet(el)!.shadowRoot!.querySelector("[data-pay-notice]"))).toBe(
        t("equipment.picked_up").replace("{item}", "Lector 3"),
      );
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-nfc-notice]")!.open,
      ).toBe(false);
    });
  });

  it("a card refused reader.not_held opens the sheet with the error under Card reader", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(
      onTill({
        getDeviceEquipment,
        takeBillPayment: vi.fn().mockRejectedValue({ code: "reader.not_held", status: 409 }),
      }),
    );
    await openTablePay(el);
    const charge = await readyBillCharge(el);
    getDeviceEquipment.mockResolvedValue(equipmentOf(null));
    const readsBefore = getDeviceEquipment.mock.calls.length;

    await userEvent.click(charge);
    await flush(el);
    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
    await flush(el);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ entry: "reader", readerId: SECOND_READER.id });
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_held"));
    expect(
      dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
        .error,
    ).toBe("");
    expect(dialog(el)!.shadowRoot!.textContent).not.toContain(codeMessage("reader.not_held"));
  });

  it("a card refused reader.not_held from Pay's form, after a cash part, shows the error under Card reader", async () => {
    const previewBillPayment = vi.fn(async (_id: string, request: { method: string }) =>
      request.method === "cash"
        ? cash("40.00", "0.00")
        : { ...wholeCard, applied: "80.00", charged: "80.00" },
    );
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const takeBillPayment = vi.fn(async (_id: string, request: BillPaymentRequest) => {
      if (request.method === "card") throw { code: "reader.not_held", status: 409 };
      const paid = { received: "40.00", outstanding: "80.00" };
      getBillBalance.mockResolvedValue(balanceOf(paid));
      return takenOf({ applied: "40.00", tendered: "40.00", change: "0.00" }, paid);
    });
    const { el } = await mountTill(onTill({ previewBillPayment, takeBillPayment, getBillBalance }));
    await openTablePay(el);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(inDialog(el, "[data-quiet-pay]")).toBeNull();
    expect(deviceSheet(el)).toBeNull();

    await choosePayMethod(el, "card");
    await type(el, "amount", "80");
    await press(el, "[data-pay-continue]");
    await press(el, "[data-pay-confirm]");
    await flush(el);

    expect(sent().map((request) => request.method)).toEqual(["cash", "card"]);
    // The send cleared the cash part's result and the refusal the confirmation, so Pay is back on
    // the view that draws the sheet.
    expect(inDialog(el, "[data-quiet-pay]")).not.toBeNull();
    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
    expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_held"));
    expect(
      dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
        .error,
    ).toBe("");
  });

  it.each(["printed", "parked"] as const)(
    "shows the reader refusal on a %s bill from Find a bill",
    async (kind) => {
      const printed = kind === "printed";
      const found = {
        ...billRow({
          workingOrderId: "wo-4",
          partyId: printed ? "v-departed" : null,
          total: "30.00",
          paid: "5.00",
          stillOwed: "25.00",
          state: "part-paid",
          orderStatus: printed ? "placed" : "open",
          collectionStatus: null,
          invoiceNumber: printed ? "A/7" : null,
        }),
        edit: {
          billId: "wo-4",
          editorVersion: 9,
          editorId: null,
          editorName: null,
          draftId: null,
          draftRevision: null,
        },
      };
      const { el } = await mountTill(
        onTill({
          getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
          findBillOptions: vi.fn().mockResolvedValue(billOptions),
          listInvoiceCorrections: vi
            .fn()
            .mockResolvedValue({ corrections: [], waitingRefunds: [] }),
          listBills: vi.fn().mockResolvedValue(listPage([found])),
          getFindBill: vi.fn().mockResolvedValue(found),
          retrieveWorkingOrder: vi.fn().mockResolvedValue({
            id: found.workingOrderId,
            orderNumber: found.orderNumber,
            zoneId: null,
            label: found.label,
            kitchenNote: {
              scope: { workingOrderId: found.workingOrderId },
              note: null,
              revision: 0,
              ownerRevision: 0,
            },
            discounts: [],
            lines: [],
          }),
          getBillBalance: vi.fn().mockResolvedValue(
            balanceOf({
              status: "placed",
              total: "30.00",
              received: "5.00",
              outstanding: "25.00",
            }),
          ),
          previewBillPayment: vi
            .fn()
            .mockResolvedValue({ ...wholeCard, applied: "25.00", charged: "25.00" }),
          takeBillPayment: vi.fn().mockRejectedValue({ code: "reader.not_held", status: 409 }),
        }),
      );
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-shell")!, "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: found,
      });
      await flush(el);
      if (printed) {
        expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
        await userEvent.click(await readyBillCharge(el));
      } else {
        expect(dialog(el)?.quiet).toBe(false);
        await type(el, "amount", "25");
        await choosePayMethod(el, "card");
        await press(el, "[data-pay-continue]");
        await press(el, "[data-pay-confirm]");
      }
      await flush(el);

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
      if (printed) {
        expect(sent()[0]).toHaveProperty("readerId", SECOND_READER.id);
        await expect.poll(() => deviceSheetOpen(el)).toBe(true);
        expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_held"));
      } else {
        expect(sent()[0]).not.toHaveProperty("readerId");
        expect(deviceSheet(el)).toBeNull();
        expect(dialog(el)!.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(
          codeMessage("reader.not_held"),
        );
      }
    },
  );

  it("Charge names the reader the sheet shows, so a reader changed since is refused rather than charged", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "card", entry: "reader", applied: "120.00", tendered: null, change: null },
          { received: "120.00", outstanding: "0.00" },
        ),
      );
    const { el } = await mountTill(onTill({ takeBillPayment }));
    await openTablePay(el);
    await deviceSheet(el)!.updateComplete;
    expect(field(el, "cardReaderId")!.value).toBe(SECOND_READER.id);

    await userEvent.click(await readyBillCharge(el));
    await flush(el);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      method: "card",
      entry: "reader",
      readerId: SECOND_READER.id,
    });
  });

  it("draws the device sheet on Pay when the till's equipment could not be read, and Pay reads it again", async () => {
    const getDeviceEquipment = vi.fn().mockRejectedValue({ code: "server.internal", status: 500 });
    const { el } = await mountTill(onTill({ getDeviceEquipment }));
    const order = await openTable(el);
    const readsBefore = getDeviceEquipment.mock.calls.length;
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);
    await skipGuestBill(el);

    expect(dialog(el)!.equipment).toBeNull();
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    await openDeviceSheet(el);
    expect(deviceSheetOpen(el)).toBe(true);
  });

  it("a till whose equipment could not be read charges no card: the sheet says why under Card reader, and the read that answers next names its reader", async () => {
    const getDeviceEquipment = vi.fn().mockRejectedValue({ code: "server.internal", status: 500 });
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "card", entry: "reader", applied: "120.00", tendered: null, change: null },
          { received: "120.00", outstanding: "0.00" },
        ),
      );
    const { el } = await mountTill(onTill({ getDeviceEquipment, takeBillPayment }));
    await openTablePay(el);
    getDeviceEquipment.mockResolvedValue(equipmentOf(SECOND_READER));
    const readsBefore = getDeviceEquipment.mock.calls.length;

    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
    await flush(el);

    expect(sent()).toEqual([]);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_shown"));
    expect(
      dialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
        .error,
    ).toBe("");

    await vi.waitFor(() => expect(field(el, "cardReaderId")!.value).toBe(SECOND_READER.id));
    deviceSheet(el)!.hide();
    await flush(el);
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ entry: "reader", readerId: SECOND_READER.id });
  });

  it("a till showing no ready reader, on a bill whose earlier card got no answer, charges no card and says that card may have gone through, never that nothing was charged", async () => {
    const pending = cardPaymentOf({ state: "pending", applied: "40.00", receivedAt: null });
    const waiting = balanceOf({ reserved: "40.00", outstanding: "80.00", payments: [pending] });
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const takeBillPayment = vi.fn(async () => {
      if (takeBillPayment.mock.calls.length > 1) throw new Error("no second card may be sent");
      getBillBalance.mockResolvedValue(waiting);
      return { ...takenOf(pending, waiting), outcome: "timeout" as const };
    });
    const previewBillPayment = vi
      .fn()
      .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" });
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(
      onTill({ getDeviceEquipment, getBillBalance, takeBillPayment, previewBillPayment }),
    );
    const order = await openTable(el);
    let answer!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
    );
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await skipGuestBill(el);
    await vi.waitFor(() => expect(typeof answer).toBe("function"));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
    expect(dialog(el)!.taken?.pending).toBe("40.00");

    previewBillPayment.mockResolvedValue({ ...wholeCard, applied: "80.00", charged: "80.00" });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "80");
    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-pay-card-ask-take]")).not.toBeNull();
    answer(equipmentOf(null));
    await flush(el);
    expect(deviceSheetOpen(el)).toBe(false);
    const readsBefore = getDeviceEquipment.mock.calls.length;

    await press(el, "[data-pay-card-ask-take]");
    await flush(el);
    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
    await flush(el);

    expect(sent()).toHaveLength(1);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_shown_unknown"));
    const notCharged = t("bill_pay.reader_not_shown").split(". ").at(-1)!;
    expect(t("bill_pay.reader_not_held")).toContain(notCharged);
    const shownText = (root: ParentNode): string =>
      [...root.querySelectorAll("*")]
        .map((node) => (node.shadowRoot === null ? "" : shownText(node.shadowRoot)))
        .join(" ") + ` ${root.textContent ?? ""}`;
    expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(notCharged);
  });

  it("a card confirmation whose reader the opening read took away charges nothing, and the sheet says why", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const takeBillPayment = vi.fn(async (_id: string, request: BillPaymentRequest) => {
      if (request.method === "card") throw new Error("no card may be sent");
      const paid = { received: "40.00", outstanding: "80.00" };
      getBillBalance.mockResolvedValue(balanceOf(paid));
      return takenOf({ applied: "40.00", tendered: "40.00", change: "0.00" }, paid);
    });
    const previewBillPayment = vi.fn(async (_id: string, request: { method: string }) =>
      request.method === "cash"
        ? cash("40.00", "0.00")
        : { ...wholeCard, applied: "80.00", charged: "80.00" },
    );
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(
      onTill({ getDeviceEquipment, getBillBalance, takeBillPayment, previewBillPayment }),
    );
    const order = await openTable(el);
    let answer!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
    );
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await skipGuestBill(el);
    await vi.waitFor(() => expect(typeof answer).toBe("function"));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    await choosePayMethod(el, "card");
    await type(el, "amount", "80");
    await press(el, "[data-pay-continue]");
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();

    answer(equipmentOf(null));
    await flush(el);
    await press(el, "[data-pay-confirm]");
    await flush(el);

    expect(sent().map((request) => request.method)).toEqual(["cash"]);
    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
    expect(field(el, "cardReaderId")!.error).toBe(t("bill_pay.reader_not_shown"));
  });

  it("an earlier Pay's equipment answer, arriving after a newer Pay's, leaves the newer reader shown", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(onTill({ getDeviceEquipment }));
    const order = await openTable(el);
    const openPay = () => order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    let answerFirst!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment
      .mockImplementationOnce(
        () => new Promise<DeviceEquipment>((resolve) => (answerFirst = resolve)),
      )
      .mockResolvedValueOnce(equipmentOf(THIRD_READER));
    openPay();
    await flush(el);
    await vi.waitFor(() => expect(typeof answerFirst).toBe("function"));
    await closeBillPay(el);

    openPay();
    await flush(el);
    await vi.waitFor(() =>
      expect(payReaderOf(dialog(el)?.equipment ?? null)).toMatchObject({ id: THIRD_READER.id }),
    );
    answerFirst(equipmentOf(SECOND_READER));
    await flush(el);

    expect(payReaderOf(dialog(el)!.equipment)).toMatchObject({ id: THIRD_READER.id });
  });

  it("a poll answer sent before Pay's opening read, arriving after it, leaves the opening read's reader shown", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(onTill({ getDeviceEquipment }));
    const order = await openTable(el);
    let answerPoll!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment
      .mockImplementationOnce(
        () => new Promise<DeviceEquipment>((resolve) => (answerPoll = resolve)),
      )
      .mockResolvedValueOnce(equipmentOf(THIRD_READER));
    vi.advanceTimersByTime(15_000);
    await flush(el);
    await vi.waitFor(() => expect(typeof answerPoll).toBe("function"));

    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() =>
      expect(payReaderOf(dialog(el)?.equipment ?? null)).toMatchObject({ id: THIRD_READER.id }),
    );
    answerPoll(equipmentOf(SECOND_READER));
    await flush(el);

    expect(payReaderOf(dialog(el)!.equipment)).toMatchObject({ id: THIRD_READER.id });
  });

  it("an opening read answering while a cash payment is out picks up no reader", async () => {
    const onlyReader: DeviceEquipment = {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER]),
      ],
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(onlyReader);
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
    const previewBillPayment = vi.fn(async (_id: string, request: { method: string }) =>
      request.method === "cash" ? cash("120.00", "0.00") : wholeCard,
    );
    const { el } = await mountTill(
      onTill({ getDeviceEquipment, setDeviceEquipment, takeBillPayment, previewBillPayment }),
    );
    const order = await openTable(el);
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await skipGuestBill(el);
    expect(opening).toHaveLength(1);

    await takeCash(el, { tendered: "120" });
    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(dialog(el)!.busy).toBe(true);

    opening[0]!(onlyReader);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("an opening read answering after a cash part was taken while it was out picks up no reader", async () => {
    const oneFreeReader: DeviceEquipment = {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER]),
      ],
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(null));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const takeBillPayment = vi.fn(async () => {
      const paid = { received: "40.00", outstanding: "80.00" };
      getBillBalance.mockResolvedValue(balanceOf(paid));
      return takenOf({ applied: "40.00", tendered: "40.00", change: "0.00" }, paid);
    });
    const { el } = await mountTill(
      onTill({
        getDeviceEquipment,
        setDeviceEquipment,
        getBillBalance,
        takeBillPayment,
        previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "0.00")),
      }),
    );
    const order = await openTable(el);
    let answer!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
    );
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await skipGuestBill(el);
    await vi.waitFor(() => expect(typeof answer).toBe("function"));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(sent().map((request) => request.method)).toEqual(["cash"]);
    await vi.waitFor(() => expect(dialog(el)?.balance?.received).toBe("40.00"));
    expect(dialog(el)!.busy).toBe(false);

    answer(oneFreeReader);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("holds the cash Continue while an equipment change is out, and enables it after", async () => {
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve) => {
          answer = () => resolve(equipmentOf(THIRD_READER));
        }),
    );
    const { el } = await mountTill(onTill({ setDeviceEquipment }));
    await openTablePay(el);
    await type(el, "tendered", "120");
    const proceed = () =>
      inDialog(el, "[data-pay-continue]") as HTMLElement & { disabled: boolean };
    expect(proceed().disabled).toBe(false);

    inDialog(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    await pickReader(el, "Lector 3");
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await press(el, "[data-quiet-pay-cash]");
    // The first Cash screen's quote cannot satisfy the wait for a different amount.
    await typeCash(el, "121", false);
    await expect
      .poll(() => dialog(el)!.checkedQuote?.request.asked.pay)
      .toEqual({ method: "cash", tendered: "121" });
    await flush(el);
    expect(proceed().disabled).toBe(true);

    answer();
    await flush(el);
    expect(proceed().disabled).toBe(false);
  });

  it("Pay on the Counter draws the device sheet and reads the equipment again", async () => {
    const product = {
      id: "meal",
      menuItemId: "offer-meal",
      menuId: "cat-default",
      name: "Lunch",
      pricingUnit: "each" as const,
      unitPrice: "30.00",
      category: null,
      allergens: null,
    };
    let id = "";
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const { el } = await mountTill(
      onTill({
        getDeviceEquipment,
        parkOrder: vi.fn(async (request: { id: string }) => {
          id = request.id;
          return { id, orderNumber: 7 };
        }),
        retrieveWorkingOrder: vi.fn(async () => ({
          zoneId: null,
          id,
          orderNumber: 7,
          revision: 0,
          label: null,
          expectedEdit: null,
          kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
          discounts: [],
          lines: [
            { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
          ],
        })),
        getTabLines: vi.fn().mockResolvedValue({
          revision: 0,
          lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
        }),
        getBillBalance: vi.fn(async () =>
          balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
        ),
        takeBillPayment: vi.fn(async () =>
          takenOf(
            { applied: "30.00", tendered: "30.00", change: "0.00" },
            { workingOrderId: id, total: "30.00", received: "30.00", outstanding: "0.00" },
          ),
        ),
      }),
    );
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct(product, "1");
    await flush(el);
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    const readsBefore = getDeviceEquipment.mock.calls.length;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);

    expect(inDialog(el, "wt-full-screen-panel[data-quiet-pay]")).not.toBeNull();
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    await openDeviceSheet(el);
    expect(deviceSheetOpen(el)).toBe(true);
    expect(field(el, "cardReaderId")).not.toBeNull();
  });
});

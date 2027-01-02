import { liveReadFixture } from "../test/live-connection.js";
import { deferred } from "../test/clock-app.js";
import { allZones } from "../test/floor-navigation.js";
import { zone } from "../test/party-app-fixture.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { commands, page, userEvent } from "vitest/browser";
import { type WtInput, type WtCombobox } from "@waitron/ui";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import { codeMessage } from "./i18n/codes.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { TillEquipmentDialog } from "./widgets/equipment-dialog.js";
import type { TillProfileDialog } from "./widgets/profile-dialog.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type {
  DeviceEquipment,
  EquipmentChange,
  EquipmentItem,
  RoleEquipment,
} from "./api/device-session-api.js";
import type { ZoneOffers } from "./api/menu-api.js";
import {
  coffee,
  counter,
  currentApi,
  emit,
  fakeSessionActivity,
  fixtureOffers,
  flush,
  lock,
  mountApp,
  openMore,
  resetDraftServer,
  saleResult,
  schedule,
  setCurrentApi,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";

async function openEquipmentFromMore(el: TillApp) {
  const menu = await openMore(el, "phone");
  await userEvent.click(menu.querySelector<HTMLElement>(".equipment")!);
}

async function profileButtonInMore(el: TillApp) {
  return (await openMore(el, "phone")).querySelector<HTMLElement>(".profile");
}

async function openProfileFromMore(el: TillApp) {
  await userEvent.click((await profileButtonInMore(el))!);
}

beforeEach(() => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith("waitron.zoneMenu.") || key.startsWith("waitron.kitchenDisplayLanguage."))
      localStorage.removeItem(key);
  setLocale("es-ES");
  resetDraftServer();
});
const initialUrl = location.href;
const initialPageLanguage = document.documentElement.lang;
afterEach(() => {
  cleanupWidgets();
  document.documentElement.lang = initialPageLanguage;
  if (vi.isMockFunction(history.pushState)) vi.mocked(history.pushState).mockRestore();
  history.replaceState(null, "", initialUrl);
});

describe("the device's equipment, chosen from More", () => {
  const item = (id: string, name: string, extra: Partial<EquipmentItem> = {}): EquipmentItem => ({
    id,
    name,
    portable: false,
    available: true,
    busy: false,
    heldBy: null,
    ...extra,
  });
  const P1 = item("P1", "Counter printer");
  const P2 = item("P2", "Bar printer");
  const P3 = item("P3", "Kitchen printer");
  const POFF = item("P-off", "Old printer", { available: false });
  const S1 = item("S1", "Counter slip printer");
  const S2 = item("S2", "Portable slip printer");
  const KNOWN = new Map([P1, P2, P3, POFF, S1, S2].map((each) => [each.id, each]));

  /** The five roles as the server answers them for these explicit receipt and slip choices: the
   * receipt chosen from P1 and P2, the slip from S1 and S2, no drawer, invoice printer or reader. */
  function equipmentOf(chosen: { receipt: string | null; payment_slip: string | null }) {
    const role = (name: "receipt" | "payment_slip", choices: EquipmentItem[]): RoleEquipment => {
      const picked = chosen[name] === null ? null : KNOWN.get(chosen[name])!;
      return {
        role: name,
        selection: picked === null ? "default" : "item",
        chosenId: picked?.id ?? null,
        resolved:
          picked === null
            ? null
            : { id: picked.id, name: picked.name, available: picked.available },
        chosen: picked,
        default: null,
        choices,
      };
    };
    const none = (name: "cash_drawer" | "invoice" | "card_terminal"): RoleEquipment => ({
      role: name,
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
      default: null,
      choices: [],
    });
    return {
      roles: [
        role("receipt", [P1, P2]),
        role("payment_slip", [S1, S2]),
        none("cash_drawer"),
        none("invoice"),
        none("card_terminal"),
      ],
    } satisfies DeviceEquipment;
  }
  // A switched-off receipt printer the device stays on: it is not among the choices.
  const initial = equipmentOf({ receipt: "P-off", payment_slip: "S1" });
  const pick = (role: "receipt" | "payment_slip", id: string): EquipmentChange => ({
    role,
    selection: { id },
    via: "list",
    takeOver: false,
  });
  const equipmentDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog");
  const chosenIn = (el: TillApp, role: "receipt" | "payment_slip") =>
    equipmentDialog(el)!.equipment!.roles.find((each) => each.role === role)!.chosenId;

  async function openEquipment(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      getDeviceEquipment: vi.fn().mockResolvedValue(initial),
      ...overrides,
    });
    await toCounter(el, false);
    expect(equipmentDialog(el)).toBeNull();
    await openEquipmentFromMore(el);
    await flush(el);
    return el;
  }

  it("shows a single explanation when an order-only profile cannot use hardware", async () => {
    const el = await openEquipment({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-orders"] }),
    });
    const root = equipmentDialog(el)!.shadowRoot!;
    expect(root.querySelectorAll("[data-equipment-row]")).toHaveLength(0);
    expect(root.querySelector(".empty-read-message")?.textContent).toBe(t("equipment.empty"));
  });

  it("keeps the printers available after sign-in when the first profile read failed", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockRejectedValue(new TypeError("offline")),
      getDeviceEquipment: vi.fn().mockResolvedValue(initial),
    });
    await toCounter(el, false);
    emit(el.shadowRoot!.querySelector(".app")!, "open-equipment");
    await flush(el);
    expect(equipmentDialog(el)!.capabilities).toBeNull();
    expect(
      equipmentDialog(el)!.shadowRoot!.querySelector('[data-equipment-row="receipt"]'),
    ).not.toBeNull();
  });

  it("an NFC printer tap reaches the app's selection queue without naming a row", async () => {
    const { installNfc, FakeNdefReader, NFC_EQUIPMENT, PRINTER_ID } =
      await import("../test/equipment-nfc.js");
    installNfc();
    try {
      const stored: DeviceEquipment = {
        roles: NFC_EQUIPMENT.roles.map((role) =>
          role.role === "receipt" || role.role === "payment_slip"
            ? {
                ...role,
                selection: "item",
                chosenId: PRINTER_ID,
                chosen: role.choices[0]!,
                resolved: { id: PRINTER_ID, name: "Portable printer", available: true },
              }
            : role,
        ),
      };
      const setDeviceEquipment = vi.fn().mockResolvedValue(stored);
      const el = await openEquipment({
        getDeviceEquipment: vi.fn().mockResolvedValue(NFC_EQUIPMENT),
        setDeviceEquipment,
      });
      await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal?.aborted).toBe(false));
      const dialogReader = FakeNdefReader.instances.at(-1)!;
      dialogReader.read(`waitron-equipment:printer:${PRINTER_ID}`);
      await flush(el);
      expect(setDeviceEquipment.mock.calls).toEqual([
        [
          { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
          { signal: expect.any(AbortSignal) },
        ],
      ]);
      expect(equipmentDialog(el)!.equipment).toEqual(stored);
      emit(equipmentDialog(el)!, "close");
      await flush(el);
      expect(dialogReader.signal!.aborted).toBe(true);
      await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)).not.toBe(dialogReader));
      expect(FakeNdefReader.instances.at(-1)!.signal!.aborted).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("opens the dialog with the device's equipment as the server answers it", async () => {
    const el = await openEquipment();

    const dialog = equipmentDialog(el)!;
    expect(dialog.open).toBe(true);
    expect(dialog.equipment).toEqual(initial);
    expect(dialog.error).toBeNull();
  });

  it("sends the choice picked and shows what the server stored", async () => {
    const stored = equipmentOf({ receipt: "P-off", payment_slip: "S2" });
    const setDeviceEquipment = vi.fn().mockResolvedValue(stored);
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(setDeviceEquipment.mock.calls[0]).toEqual([
      pick("payment_slip", "S2"),
      { signal: expect.any(AbortSignal) },
    ]);
    const dialog = equipmentDialog(el)!;
    expect(dialog.equipment).toEqual(stored);
    expect(dialog.error).toBeNull();
  });

  it("keeps the dialog open with the refusal when the server refuses the choice", async () => {
    const setDeviceEquipment = vi.fn().mockRejectedValue({
      field: "receiptPrinterId",
      code: "device.binding_invalid",
      status: 400,
    });
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);

    const dialog = equipmentDialog(el)!;
    expect(dialog).not.toBeNull();
    expect(dialog.error).toEqual({ code: "device.binding_invalid", field: "receiptPrinterId" });
    expect(dialog.equipment).toEqual(initial);
  });

  it("shows saved hardware while refreshing and stays closed after Cancel", async () => {
    const reply = deferred<typeof initial>();
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockReturnValue(reply.promise);
    const el = await openEquipment({ getDeviceEquipment });
    expect(equipmentDialog(el)?.equipment).toEqual(initial);
    emit(equipmentDialog(el)!, "close");
    await flush(el);
    reply.resolve(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
    await flush(el);
    expect(equipmentDialog(el)).toBeNull();
  });

  it("opens on the equipment read at sign-in when reading it again fails", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await openEquipment({ getDeviceEquipment });

    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(equipmentDialog(el)!.equipment).toEqual(initial);
  });

  it("offers what the device answers when the dialog opens, not what it answered at sign-in", async () => {
    const later = equipmentOf({ receipt: "P2", payment_slip: "S1" });
    const getDeviceEquipment = vi.fn().mockResolvedValueOnce(initial).mockResolvedValue(later);
    const el = await openEquipment({ getDeviceEquipment });

    expect(equipmentDialog(el)!.equipment).toEqual(later);
  });

  it("opens with no equipment known when the device could never be read", async () => {
    const el = await openEquipment({
      getDeviceEquipment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    expect(equipmentDialog(el)!.equipment).toBeNull();
  });

  it("shows a choice that got no answer as a failure naming no field", async () => {
    const el = await openEquipment({
      setDeviceEquipment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);

    const dialog = equipmentDialog(el)!;
    expect(dialog.error).toEqual({ code: "server.internal" });
    expect(chosenIn(el, "payment_slip")).toBe("S1");
  });

  it("sends a later choice only once the earlier one has answered, and shows the later one's answer", async () => {
    const answers: ((value: unknown) => void)[] = [];
    const setDeviceEquipment = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    answers[0]!(equipmentOf({ receipt: "P1", payment_slip: "S1" }));
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    answers[1]!(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
    await flush(el);

    expect(chosenIn(el, "receipt")).toBe("P2");
  });

  it("shows no refusal of an earlier choice once the later one succeeds", async () => {
    const answers: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
    const setDeviceEquipment = vi.fn(
      () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
    );
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    answers[0]!.reject({ field: "receiptPrinterId", code: "device.binding_invalid", status: 400 });
    await flush(el);
    answers[1]!.resolve(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
    await flush(el);

    expect(equipmentDialog(el)!.error).toBeNull();
    expect(chosenIn(el, "receipt")).toBe("P2");
  });

  it("shows an earlier choice's success with a later choice's refusal", async () => {
    const answers: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
    const setDeviceEquipment = vi.fn(
      () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
    );
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    answers[0]!.resolve(equipmentOf({ receipt: "P1", payment_slip: "S1" }));
    await flush(el);
    answers[1]!.reject({ field: "receiptPrinterId", code: "device.binding_invalid", status: 400 });
    await flush(el);

    expect(chosenIn(el, "receipt")).toBe("P1");
    expect(equipmentDialog(el)!.error).toEqual({
      code: "device.binding_invalid",
      field: "receiptPrinterId",
    });
  });

  it("keeps the pick and refusal visible while Save is retried", async () => {
    let answer!: (value: unknown) => void;
    const refusal = { field: "receiptPrinterId", code: "device.binding_invalid", status: 400 };
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const el = await openEquipment({ setDeviceEquipment });
    const receiptBox = () =>
      equipmentDialog(el)!.shadowRoot!.querySelector<WtCombobox>(
        'wt-combobox[name="receiptPrinterId"]',
      )!;
    const save = () =>
      equipmentDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-equipment-save]")!;

    await chooseOption(receiptBox(), "P2");
    await userEvent.click(save());
    await flush(el);
    expect(equipmentDialog(el)!.error).toEqual({
      code: "device.binding_invalid",
      field: "receiptPrinterId",
    });
    await userEvent.click(save());
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(receiptBox().value).toBe("P2");
    expect(equipmentDialog(el)!.error).toEqual({
      code: "device.binding_invalid",
      field: "receiptPrinterId",
    });

    answer(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
    await vi.waitFor(() => expect(equipmentDialog(el)).toBeNull());
  });

  /** The device with reader R1 among its choices, then once the refused pick turned out not to be
   * free: P2 carried by the bar till, or R1 busy with another device's payment. */
  function refusedPick(code: "device.equipment_held" | "reader.payment_in_progress") {
    const R1 = item("R1", "Bar reader");
    const before = structuredClone(initial);
    before.roles[4]!.choices = [R1];
    const after = structuredClone(before);
    if (code === "device.equipment_held") {
      after.roles[0]!.choices[1] = {
        ...P2,
        heldBy: { deviceId: "dev-bar", deviceName: "Bar till", personName: "Ana" },
      };
      return {
        before,
        after,
        change: pick("receipt", "P2"),
        refusal: { code, status: 409, field: "receiptPrinterId" },
        shown: { code, field: "receiptPrinterId" },
      };
    }
    after.roles[4]!.choices = [{ ...R1, busy: true }];
    return {
      before,
      after,
      change: {
        role: "card_terminal",
        selection: { id: "R1" },
        via: "list",
        takeOver: false,
      } satisfies EquipmentChange,
      refusal: { code, status: 409 },
      shown: { code },
    };
  }

  it.each(["device.equipment_held", "reader.payment_in_progress"] as const)(
    "after a %s refusal the list is read again, so it shows why, and the refusal stays shown",
    async (code) => {
      const { before, after, change, refusal, shown } = refusedPick(code);
      const getDeviceEquipment = vi.fn().mockResolvedValue(before);
      const el = await openEquipment({
        getDeviceEquipment,
        setDeviceEquipment: vi.fn().mockRejectedValue(refusal),
      });
      const reads = getDeviceEquipment.mock.calls.length;
      getDeviceEquipment.mockResolvedValue(after);

      emit(equipmentDialog(el)!, "equipment-change", change);
      await flush(el);
      await flush(el);

      expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1);
      expect(equipmentDialog(el)!.equipment).toEqual(after);
      expect(equipmentDialog(el)!.error).toEqual(shown);
    },
  );

  it("after a printer.not_found refusal the list is read again, so a printer deleted elsewhere drops out", async () => {
    const after = structuredClone(initial);
    after.roles[0]!.choices = after.roles[0]!.choices.filter((choice) => choice.id !== "P2");
    const getDeviceEquipment = vi.fn().mockResolvedValue(initial);
    const el = await openEquipment({
      getDeviceEquipment,
      setDeviceEquipment: vi
        .fn()
        .mockRejectedValue({ code: "printer.not_found", params: { id: "P2" }, status: 400 }),
    });
    const reads = getDeviceEquipment.mock.calls.length;
    getDeviceEquipment.mockResolvedValue(after);

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1);
    expect(equipmentDialog(el)!.equipment).toEqual(after);
    expect(equipmentDialog(el)!.error).toEqual({ code: "printer.not_found" });
  });

  it("after a reader.not_found refusal the list is read again, so a deleted reader drops out", async () => {
    const R1 = item("R1", "Bar reader");
    const before = structuredClone(initial);
    before.roles[4]!.choices = [R1];
    const after = structuredClone(initial);
    const getDeviceEquipment = vi.fn().mockResolvedValue(before);
    const el = await openEquipment({
      getDeviceEquipment,
      setDeviceEquipment: vi
        .fn()
        .mockRejectedValue({ code: "reader.not_found", params: { id: "R1" }, status: 400 }),
    });
    const reads = getDeviceEquipment.mock.calls.length;
    getDeviceEquipment.mockResolvedValue(after);

    emit(equipmentDialog(el)!, "equipment-change", {
      role: "card_terminal",
      selection: { id: "R1" },
      via: "list",
      takeOver: false,
    } satisfies EquipmentChange);
    await flush(el);
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1);
    expect(equipmentDialog(el)!.equipment).toEqual(after);
    expect(equipmentDialog(el)!.error).toEqual({ code: "reader.not_found" });
  });

  it("after any other refusal the list is not read again", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(initial);
    const el = await openEquipment({
      getDeviceEquipment,
      setDeviceEquipment: vi.fn().mockRejectedValue({
        code: "device.binding_invalid",
        field: "receiptPrinterId",
        status: 400,
      }),
    });
    const reads = getDeviceEquipment.mock.calls.length;

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(reads);
  });

  /** A server holding the device's choices, which both reads and choices go through. */
  function equipmentServer() {
    const stored: { receipt: string | null; payment_slip: string | null } = {
      receipt: "P-off",
      payment_slip: "S1",
    };
    const store = (change: EquipmentChange) => {
      stored[change.role as "receipt" | "payment_slip"] =
        change.selection === "default" ? null : change.selection.id;
    };
    const getDeviceEquipment = vi.fn(async () => equipmentOf(stored));
    return { stored, store, getDeviceEquipment };
  }

  it("sends a slip choice picked during a receipt choice only after the receipt choice is stored, and shows both", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    // Each choice is stored only when the test releases it, and answers with everything stored then.
    const held: (() => void)[] = [];
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise((resolve) =>
          held.push(() => {
            store(change);
            resolve(equipmentOf(stored));
          }),
        ),
    );
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    held[0]!();
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    held[1]!();
    await flush(el);

    expect(stored).toEqual({ receipt: "P1", payment_slip: "S2" });
    expect(chosenIn(el, "receipt")).toBe("P1");
    expect(chosenIn(el, "payment_slip")).toBe("S2");
  });

  async function reopen(el: TillApp): Promise<void> {
    emit(equipmentDialog(el)!, "close");
    await flush(el);
    await openEquipmentFromMore(el);
    await flush(el);
  }

  it("keeps showing what another tab stored after reopening, when an earlier choice answers late", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    let answer!: () => void;
    const setDeviceEquipment = vi.fn((change: EquipmentChange) => {
      store(change);
      const answered = equipmentOf(stored);
      return new Promise((resolve) => (answer = () => resolve(answered)));
    });
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    stored.receipt = "P3";
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P3");
    answer();
    await flush(el);

    expect(chosenIn(el, "receipt")).toBe("P3");
    getDeviceEquipment.mockRejectedValue(new TypeError("Failed to fetch"));
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P3");
  });

  it("shows an earlier choice the server stored after the reopened dialog read the equipment", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    let release!: () => void;
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise(
          (resolve) =>
            (release = () => {
              store(change);
              resolve(equipmentOf(stored));
            }),
        ),
    );
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    stored.receipt = "P3";
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P3");
    release();
    await flush(el);

    expect(stored.receipt).toBe("P2");
    expect(chosenIn(el, "receipt")).toBe("P2");
  });

  it("shows a choice's answer when the reopened dialog's read, sent before it, finishes after it", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    let release!: () => void;
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise(
          (resolve) =>
            (release = () => {
              store(change);
              resolve(equipmentOf(stored));
            }),
        ),
    );
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });
    // The server answers this read from what it had stored before the choice was saved.
    let deliver!: () => void;
    getDeviceEquipment.mockImplementationOnce(() => {
      const read = equipmentOf(stored);
      return new Promise((resolve) => (deliver = () => resolve(read)));
    });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await reopen(el);
    release();
    await flush(el);
    deliver();
    await flush(el);

    expect(stored.receipt).toBe("P2");
    expect(chosenIn(el, "receipt")).toBe("P2");
    getDeviceEquipment.mockRejectedValue(new TypeError("Failed to fetch"));
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P2");
  });

  it("sends a later pick after a choice whose request rejects with nothing", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValueOnce(undefined)
      .mockResolvedValue(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    await flush(el);
    expect(equipmentDialog(el)!.error).toEqual({ code: "server.internal" });
    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(chosenIn(el, "receipt")).toBe("P2");
    expect(equipmentDialog(el)!.error).toBeNull();
  });

  it("gives up on a choice that gets no answer within the request limit, and sends the next pick", async () => {
    let calls = 0;
    const setDeviceEquipment = vi.fn((_change: unknown, options?: { signal?: AbortSignal }) => {
      calls++;
      if (calls > 1) return Promise.resolve(equipmentOf({ receipt: "P2", payment_slip: "S1" }));
      // Like fetch, the hung request rejects only when its signal aborts.
      return new Promise((_, reject) =>
        options?.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
      );
    });
    const el = await openEquipment({ setDeviceEquipment });

    vi.useFakeTimers();
    try {
      emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
      emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
      await vi.advanceTimersByTimeAsync(149_999);
      expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(chosenIn(el, "receipt")).toBe("P2");
    expect(equipmentDialog(el)!.error).toBeNull();
  });

  it("sends a pick while the read after an earlier choice has no answer", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    let release!: () => void;
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise(
          (resolve) =>
            (release = () => {
              store(change);
              resolve(equipmentOf(stored));
            }),
        ),
    );
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await reopen(el);
    // The read made because the reopened dialog's read came back while the choice was out.
    getDeviceEquipment.mockImplementationOnce(() => new Promise(() => {}));
    release();
    await flush(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(4);
    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
  });

  it("reads the equipment again when a read it set aside came back while a later choice was out", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    // Each choice is stored when sent and answers when the test says.
    const answers: (() => void)[] = [];
    const setDeviceEquipment = vi.fn((change: EquipmentChange) => {
      store(change);
      const answered = equipmentOf(stored);
      return new Promise((resolve) => answers.push(() => resolve(answered)));
    });
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    await flush(el);
    await reopen(el);
    // The read made because the reopened dialog's read came back while the first choice was out,
    // which the server answers late.
    let deliver!: () => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise((resolve) => (deliver = () => resolve(equipmentOf(stored)))),
    );
    answers[0]!();
    await flush(el);
    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);
    answers[1]!();
    await flush(el);
    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    stored.receipt = "P3";
    deliver();
    await flush(el);
    answers[2]!();
    await flush(el);

    expect(chosenIn(el, "receipt")).toBe("P3");
    expect(chosenIn(el, "payment_slip")).toBe("S2");
  });

  /** A choice of receipt P2 the reopened dialog's read came back during, so its answer is set
   * aside, and the read made once it answers fails. */
  async function choiceSetAsideThenReadFails() {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    let release!: () => void;
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise((resolve) => {
          release = () => {
            store(change);
            resolve(equipmentOf(stored));
          };
        }),
    );
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P-off");
    getDeviceEquipment.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    release();
    await flush(el);
    expect(stored.receipt).toBe("P2");
    return { el, getDeviceEquipment, setDeviceEquipment };
  }

  it("reads the equipment once after a choice it set aside, once per failed opening, and a later opening shows what the server stored", async () => {
    const { el, getDeviceEquipment } = await choiceSetAsideThenReadFails();

    expect(getDeviceEquipment).toHaveBeenCalledTimes(4);
    getDeviceEquipment.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await reopen(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(5);
    await reopen(el);
    expect(chosenIn(el, "receipt")).toBe("P2");
  });

  it("reads the equipment again after the next choice answers, when the read after a choice it set aside failed", async () => {
    const { el, getDeviceEquipment, setDeviceEquipment } = await choiceSetAsideThenReadFails();

    setDeviceEquipment.mockRejectedValueOnce({
      field: "paymentSlipPrinterId",
      code: "device.binding_invalid",
      status: 400,
    });
    emit(equipmentDialog(el)!, "equipment-change", pick("payment_slip", "S2"));
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(5);
    expect(chosenIn(el, "receipt")).toBe("P2");
    expect(equipmentDialog(el)!.error).toEqual({
      code: "device.binding_invalid",
      field: "paymentSlipPrinterId",
    });
  });

  it("shows a choice the server stored when its answer never arrived", async () => {
    const { stored, store, getDeviceEquipment } = equipmentServer();
    const setDeviceEquipment = vi.fn(async (change: EquipmentChange) => {
      store(change);
      throw new TypeError("Failed to fetch");
    });
    const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P1"));
    await flush(el);

    expect(stored.receipt).toBe("P1");
    expect(equipmentDialog(el)!.error).toEqual({ code: "server.internal" });
    expect(chosenIn(el, "receipt")).toBe("P1");
  });

  it("does not show a refusal of a choice picked before the dialog was reopened", async () => {
    let refuse!: (error: unknown) => void;
    const setDeviceEquipment = vi.fn(() => new Promise((_, reject) => (refuse = reject)));
    const el = await openEquipment({ setDeviceEquipment });

    emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
    await flush(el);
    await reopen(el);
    refuse({ field: "receiptPrinterId", code: "device.binding_invalid", status: 400 });
    await flush(el);

    expect(equipmentDialog(el)!.error).toBeNull();
  });

  it("closes the dialog when the operator logs out", async () => {
    const el = await openEquipment();

    emit(shell(el)!, "logout");
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(equipmentDialog(el)).toBeNull();
  });

  it("does not open the dialog over the lock screen when the operator logs out while the equipment is read", async () => {
    let answer!: (value: unknown) => void;
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { el } = await mountApp({ getDeviceEquipment });
    await toCounter(el, false);
    await openEquipmentFromMore(el);
    await flush(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);

    emit(shell(el)!, "logout");
    await flush(el);
    answer(initial);
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(equipmentDialog(el)).toBeNull();
  });

  it("closes the dialog when it asks to close", async () => {
    const el = await openEquipment();

    emit(equipmentDialog(el)!, "close");
    await flush(el);

    expect(equipmentDialog(el)).toBeNull();
  });

  describe("beside the 15-second poll", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function poll(el: TillApp): Promise<void> {
      vi.advanceTimersByTime(15_000);
      await flush(el);
      await flush(el);
    }

    it("a poll answered while a choice is still out does not replace the choice's answer", async () => {
      const { stored, store, getDeviceEquipment } = equipmentServer();
      let release!: () => void;
      const setDeviceEquipment = vi.fn(
        (change: EquipmentChange) =>
          new Promise(
            (resolve) =>
              (release = () => {
                store(change);
                resolve(equipmentOf(stored));
              }),
          ),
      );
      const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });

      emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
      await flush(el);
      // Answered from what the server held before the choice was stored.
      await poll(el);
      expect(getDeviceEquipment).toHaveBeenCalledTimes(3);
      // So no later read can put right a stale answer that was shown.
      getDeviceEquipment.mockRejectedValue(new TypeError("Failed to fetch"));
      release();
      await flush(el);

      expect(stored.receipt).toBe("P2");
      expect(chosenIn(el, "receipt")).toBe("P2");
    });

    it("a poll sent before a choice and answered after the choice's answer is set aside", async () => {
      const { stored, store, getDeviceEquipment } = equipmentServer();
      const setDeviceEquipment = vi.fn(async (change: EquipmentChange) => {
        store(change);
        return equipmentOf(stored);
      });
      const el = await openEquipment({ getDeviceEquipment, setDeviceEquipment });
      let deliver!: () => void;
      getDeviceEquipment.mockImplementationOnce(() => {
        const read = equipmentOf(stored);
        return new Promise((resolve) => (deliver = () => resolve(read)));
      });

      await poll(el);
      emit(equipmentDialog(el)!, "equipment-change", pick("receipt", "P2"));
      await flush(el);
      expect(chosenIn(el, "receipt")).toBe("P2");
      deliver();
      await flush(el);

      expect(stored.receipt).toBe("P2");
      expect(chosenIn(el, "receipt")).toBe("P2");
    });
  });
});

describe("the device's equipment: scanning, the pay screens, takeovers and sign-ins", () => {
  const BAR_TILL = { deviceId: "dev-bar", deviceName: "Bar till", personName: "Ana" };
  const R1 = { id: "00000000-0000-4000-8000-0000000000a1", name: "Barra" };
  const R2 = { id: "00000000-0000-4000-8000-0000000000a2", name: "Terraza" };
  const PP = { id: "00000000-0000-4000-8000-0000000000b1", name: "Portable printer" };
  const item = (
    of: { id: string; name: string },
    extra: Partial<EquipmentItem> = {},
  ): EquipmentItem => ({
    ...of,
    portable: true,
    available: true,
    busy: false,
    heldBy: null,
    ...extra,
  });
  const none = (role: "payment_slip" | "cash_drawer"): RoleEquipment => ({
    role,
    selection: "default",
    chosenId: null,
    resolved: null,
    chosen: null,
    default: null,
    choices: [],
  });

  /** The device on portable printer PP and on `reader` (or none), choosing among R1 and R2; a
   * `holder` carries what the device no longer resolves to. */
  function equipmentOn(
    printer: "held" | "taken",
    reader: { id: string; name: string } | null,
    takenReader?: { id: string; name: string },
  ): DeviceEquipment {
    const readers = [R1, R2].map((each) =>
      item(each, {
        provider: "stripe",
        ...(each.id === takenReader?.id ? { heldBy: BAR_TILL } : {}),
      }),
    );
    const pp = item(PP, printer === "taken" ? { heldBy: BAR_TILL } : {});
    return {
      roles: [
        {
          role: "receipt",
          selection: printer === "held" ? "item" : "default",
          chosenId: printer === "held" ? PP.id : null,
          resolved: printer === "held" ? { ...PP, available: true } : null,
          chosen: printer === "held" ? pp : null,
          default: null,
          choices: [pp],
        },
        none("payment_slip"),
        none("cash_drawer"),
        {
          role: "card_terminal",
          selection: "default",
          chosenId: null,
          resolved:
            reader === null
              ? null
              : {
                  ...reader,
                  available: true,
                  provider: "stripe",
                  printsOwnSlipAutomatically: false,
                },
          chosen: null,
          default: readers[0]!,
          choices: readers,
        },
      ],
    };
  }

  const bootOn = (reader: { id: string; name: string } | null) => ({
    ...till,
    capabilities: [...till.capabilities, "integrated-card-payment"] as CapabilityFlag[],
    cardProvider: reader === null ? ("none" as const) : ("stripe_terminal" as const),
    activeReaders:
      reader === null
        ? []
        : [{ ...reader, provider: "stripe_terminal", printsOwnSlipAutomatically: false }],
    defaultReaderId: reader?.id,
  });
  const equipmentDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog");
  const toast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { open: boolean; message: string }>(
      "wt-toast[data-equipment-toast]",
    )!;
  const payDeviceSheet = (el: TillApp) =>
    el
      .shadowRoot!.querySelector("till-bill-pay-dialog")!
      .shadowRoot!.querySelector("till-device-sheet")!;
  const readerAtPay = (el: TillApp) =>
    payDeviceSheet(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      '[data-device-sheet-row="card_terminal"] wt-combobox',
    )!;
  async function openCounterPay(el: TillApp): Promise<void> {
    counter(el)!.store.addProduct(coffee, "2");
    await flush(el);
    await userEvent.click(
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!,
    );
    await flush(el);
  }

  /** One poll tick: only `setInterval` is faked, so every other wait in the app keeps real time. */
  async function poll(el: TillApp): Promise<void> {
    vi.advanceTimersByTime(15_000);
    await flush(el);
    await flush(el);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("scan and the list send the same request shape, but for the way it was chosen", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R2));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOn("held", R1)),
      setDeviceEquipment,
    });
    await toCounter(el, false);
    await openEquipmentFromMore(el);
    await flush(el);
    const list = equipmentDialog(el)!;

    await chooseOption(
      list.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="cardReaderId"]')!,
      R2.id,
    );
    await userEvent.click(list.shadowRoot!.querySelector<HTMLElement>("[data-equipment-save]")!);
    await vi.waitFor(() => expect(equipmentDialog(el)).toBeNull());

    await openEquipmentFromMore(el);
    await flush(el);
    const dialog = equipmentDialog(el)!;
    dialog
      .shadowRoot!.querySelector('[data-equipment-row="card_terminal"]')!
      .querySelector<HTMLElement>("[data-equipment-scan]")!
      .click();
    await dialog.updateComplete;
    await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-equipment-qr]")!);
    await dialog.updateComplete;
    dialog.shadowRoot!.querySelector("till-equipment-scanner")!.dispatchEvent(
      new CustomEvent("equipment-scanned", {
        detail: { id: R2.id },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledTimes(2);
    const [listed, scanned] = setDeviceEquipment.mock.calls.map((call) => call[0]);
    expect(listed).toEqual({
      role: "card_terminal",
      selection: { id: R2.id },
      via: "list",
      takeOver: false,
    });
    expect(scanned).toEqual({ ...listed, via: "scan" });
  });

  it("after a takeover the next poll shows a notice naming the device that took it, until dismissed", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOn("held", R1))
      .mockResolvedValue(equipmentOn("taken", R1));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment,
    });
    await toCounter(el);
    await flush(el);
    expect(toast(el).open).toBe(false);

    await poll(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(toast(el).open).toBe(true);
    expect(toast(el).message).toBe(
      t("equipment.taken_person")
        .replace("{item}", PP.name)
        .replace("{device}", "Bar till")
        .replace("{person}", "Ana"),
    );
    toast(el).dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    expect(toast(el).open).toBe(false);
    await poll(el);
    expect(toast(el).open).toBe(false);
  });

  it("a takeover notice is gone once the person signs out", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValueOnce(equipmentOn("held", R1))
        .mockResolvedValue(equipmentOn("taken", R1)),
    });
    await toCounter(el);
    await flush(el);
    await poll(el);
    expect(toast(el).open).toBe(true);

    emit(shell(el)!, "logout");
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("a sign-in's equipment read that reports a takeover after sign-out shows no notice on the lock screen", async () => {
    let answer!: (equipment: DeviceEquipment) => void;
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValueOnce(equipmentOn("held", R1))
        .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve))),
    });
    await toCounter(el);
    await flush(el);
    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el);
    emit(shell(el)!, "logout");
    await flush(el);

    answer(equipmentOn("taken", R1));
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("the takeover notice's action opens no equipment dialog over the lock screen", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOn("held", R1))
      .mockResolvedValue(equipmentOn("taken", R1));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment,
    });
    await toCounter(el);
    await flush(el);
    await poll(el);
    emit(shell(el)!, "logout");
    await flush(el);
    const reads = getDeviceEquipment.mock.calls.length;

    toast(el).dispatchEvent(new CustomEvent("wt-activate"));
    await flush(el);

    expect(lock(el)).not.toBeNull();
    expect(equipmentDialog(el)).toBeNull();
    expect(getDeviceEquipment).toHaveBeenCalledTimes(reads);
  });

  it("names only the device that took it when nobody is signed in there", async () => {
    const taken = equipmentOn("taken", R1);
    const receipt = taken.roles[0]!;
    receipt.choices = [{ ...receipt.choices[0]!, heldBy: { ...BAR_TILL, personName: null } }];
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValueOnce(equipmentOn("held", R1))
        .mockResolvedValue(taken),
    });
    await toCounter(el);
    await flush(el);

    await poll(el);

    expect(toast(el).message).toBe(
      t("equipment.taken").replace("{item}", PP.name).replace("{device}", "Bar till"),
    );
  });

  it("shows no notice when only the invoice printer changed, though another device carries it", async () => {
    // The invoice role ignores who carries a portable printer (A661 Q4-A): the server sends its
    // items with no holder, even while another device holds the same printer for its receipts.
    const invoice = (resolved: boolean): RoleEquipment => ({
      role: "invoice",
      selection: "default",
      chosenId: null,
      resolved: resolved ? { ...PP, available: true } : null,
      chosen: null,
      default: resolved ? item(PP) : null,
      choices: [item(PP)],
    });
    const withInvoice = (resolved: boolean, slipHolder: boolean): DeviceEquipment => {
      const equipment = equipmentOn("held", R1);
      equipment.roles[0] = { ...none("payment_slip"), role: "receipt" };
      equipment.roles[1] = {
        ...none("payment_slip"),
        choices: [item(PP, slipHolder ? { heldBy: BAR_TILL } : {})],
      };
      equipment.roles.splice(3, 0, invoice(resolved));
      return equipment;
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValueOnce(withInvoice(true, false))
        .mockResolvedValue(withInvoice(false, true)),
    });
    await toCounter(el);
    await flush(el);

    await poll(el);

    expect(toast(el).open).toBe(false);
  });

  it("shows no notice when a choice changed but no other device carries what it was on", async () => {
    // A manager put the receipt back on Use default from the dashboard: nobody took the printer.
    const released = equipmentOn("held", R1);
    released.roles[0] = {
      ...released.roles[0]!,
      selection: "default",
      chosenId: null,
      resolved: null,
      chosen: null,
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValueOnce(equipmentOn("held", R1))
        .mockResolvedValue(released),
    });
    await toCounter(el);
    await flush(el);

    await poll(el);

    expect(toast(el).open).toBe(false);
  });

  it("reads the equipment once a tick at the PIN screen and once a tick signed in, and makes no activity of its own", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R1));
    const sessionActivity = fakeSessionActivity();
    setCurrentApi(stubApi({ getDeviceEquipment }));
    const { el } = await mountWidget<TillApp>("till-app", {
      api: currentApi,
      sessionActivity: sessionActivity as never,
    });
    await vi.waitFor(() => expect(lock(el)?.deviceId).toBeDefined());
    const atPinScreen = sessionActivity.noteInteraction.mock.calls.length;
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(sessionActivity.noteInteraction.mock.calls.length).toBe(atPinScreen);

    await toCounter(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    const interactions = sessionActivity.noteInteraction.mock.calls.length;
    await poll(el);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(4);
    expect(sessionActivity.noteInteraction.mock.calls.length).toBe(interactions);

    emit(shell(el)!, "logout");
    await flush(el);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(5);
  });

  it("after choosing another reader in the equipment dialog, the pay screen pays on the new one without a reload", async () => {
    const getTill = vi.fn().mockResolvedValue(bootOn(R1));
    const getDeviceIdentity = vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
    });
    const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({
      getTill,
      getDeviceIdentity,
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOn("held", R1)),
      setDeviceEquipment: vi.fn().mockResolvedValue(equipmentOn("held", R2)),
      pay,
    });
    const c = await toCounter(el);
    await flush(el);
    expect(tenderPay(el).defaultReaderId).toBe(R1.id);
    expect(tenderPay(el).activeReaders.map((reader) => reader.name)).toEqual([R1.name]);
    const identityReads = getDeviceIdentity.mock.calls.length;
    c.backToCounter();
    await flush(el);
    await openEquipmentFromMore(el);
    await flush(el);
    emit(equipmentDialog(el)!, "equipment-change", {
      role: "card_terminal",
      selection: { id: R2.id },
      via: "list",
      takeOver: false,
    });
    await flush(el);
    await flush(el);
    emit(equipmentDialog(el)!, "close");
    await flush(el);

    await startCounterBasket(el);
    expect(tenderPay(el).cardProvider).toBe("stripe_terminal");
    expect(tenderPay(el).activeReaders.map(({ id, name }) => ({ id, name }))).toEqual([R2]);
    expect(tenderPay(el).defaultReaderId).toBe(R2.id);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "collect-card", {});
    await flush(el);
    expect(pay).toHaveBeenCalledOnce();
    expect(pay.mock.calls[0]![0]).not.toHaveProperty("readerId");
    // Neither the app nor the device was read again: the equipment answer names the provider.
    expect(getTill).toHaveBeenCalledOnce();
    expect(getDeviceIdentity).toHaveBeenCalledTimes(identityReads);
  });

  it.each([false, true])(
    "the pay screen carries the reader automatic-slip setting=%s from equipment",
    async (automatic) => {
      const equipment = equipmentOn("held", R2);
      equipment.roles.find(
        (role) => role.role === "card_terminal",
      )!.resolved!.printsOwnSlipAutomatically = automatic;
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(bootOn(null)),
        getDeviceEquipment: vi.fn().mockResolvedValue(equipment),
      });
      await toCounter(el);
      await flush(el);
      expect(tenderPay(el).activeReaders).toEqual([
        { ...R2, provider: "stripe_terminal", printsOwnSlipAutomatically: automatic },
      ]);
    },
  );

  it("the pay screen takes the reader and its provider from the equipment answer alone", async () => {
    const getTill = vi.fn().mockResolvedValue(bootOn(null));
    const { el } = await mountApp({
      getTill,
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOn("held", R2)),
    });
    await toCounter(el);
    await flush(el);

    expect(tenderPay(el).activeReaders).toEqual([
      { ...R2, provider: "stripe_terminal", printsOwnSlipAutomatically: false },
    ]);
    expect(tenderPay(el).defaultReaderId).toBe(R2.id);
    expect(tenderPay(el).cardProvider).toBe("stripe_terminal");
    expect(getTill).toHaveBeenCalledOnce();
  });

  it.each([
    ["sumup", ["sumup_cloud"]],
    ["simulator", []],
    [undefined, []],
  ] as const)(
    "a resolved reader whose stored provider is %s is offered as %j",
    async (provider, offered) => {
      const equipment = equipmentOn("held", R2);
      const reader = equipment.roles.find((role) => role.role === "card_terminal")!;
      reader.resolved = { ...R2, available: true, ...(provider === undefined ? {} : { provider }) };
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue(bootOn(null)),
        getDeviceEquipment: vi.fn().mockResolvedValue(equipment),
      });
      await toCounter(el);
      await flush(el);

      expect(tenderPay(el).activeReaders.map((each) => each.provider)).toEqual(offered);
      expect(tenderPay(el).cardProvider).toBe(offered[0] ?? "none");
    },
  );

  it("a reader chosen in the dialog is offered though reading the till's setup again would fail", async () => {
    const getTill = vi
      .fn()
      .mockResolvedValueOnce(bootOn(R1))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(bootOn(R2));
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R1));
    const { el } = await mountApp({
      getTill,
      getDeviceEquipment,
      setDeviceEquipment: vi.fn().mockResolvedValue(equipmentOn("held", R2)),
    });
    await toCounter(el, false);
    await openEquipmentFromMore(el);
    await flush(el);
    emit(equipmentDialog(el)!, "equipment-change", {
      role: "card_terminal",
      selection: { id: R2.id },
      via: "list",
      takeOver: false,
    });
    await flush(el);
    await flush(el);
    emit(equipmentDialog(el)!, "close");
    getDeviceEquipment.mockResolvedValue(equipmentOn("held", R2));
    await poll(el);
    await poll(el);
    await startCounterBasket(el);
    expect(tenderPay(el).activeReaders.map((reader) => reader.id)).toEqual([R2.id]);
    expect(tenderPay(el).cardProvider).toBe("stripe_terminal");
  });

  it("offers the changed profile default at Pay after the signed-in till's next equipment poll", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R1));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment,
    });
    await toCounter(el);
    await openCounterPay(el);
    const sheet = payDeviceSheet(el);
    await userEvent.click(sheet.shadowRoot!.querySelector<HTMLElement>("wt-row-actions")!);
    await flush(el);
    expect(readerAtPay(el).value).toBe(R1.id);
    expect(readerAtPay(el).shadowRoot!.querySelector('[part="value"]')!.textContent!.trim()).toBe(
      R1.name,
    );

    const changed = equipmentOn("held", R2);
    const reader = changed.roles.find((role) => role.role === "card_terminal")!;
    reader.default = reader.choices[1]!;
    getDeviceEquipment.mockResolvedValue(changed);
    await poll(el);

    expect(readerAtPay(el).value).toBe(R2.id);
    expect(readerAtPay(el).shadowRoot!.querySelector('[part="value"]')!.textContent!.trim()).toBe(
      R2.name,
    );
    expect(tenderPay(el).defaultReaderId).toBe(R2.id);
  });

  it("after the sign-in's equipment read fails, the next poll's reader is offered", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(equipmentOn("held", R2)),
    });
    await toCounter(el);
    await flush(el);
    expect(tenderPay(el).activeReaders.map((reader) => reader.id)).toEqual([R1.id]);

    await poll(el);

    expect(tenderPay(el).activeReaders.map((reader) => reader.id)).toEqual([R2.id]);
    expect(tenderPay(el).defaultReaderId).toBe(R2.id);
  });

  it("a poll sent before a profile switch and answered after it does not bring back the old profile's reader", async () => {
    const COUNTER = { id: "pr-counter", name: "Counter till" };
    const BAR = { id: "pr-bar", name: "Bar till" };
    let oldAnswer!: (value: DeviceEquipment) => void;
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOn("held", R1))
      .mockImplementationOnce(
        () => new Promise<DeviceEquipment>((resolve) => (oldAnswer = resolve)),
      )
      .mockResolvedValue(equipmentOn("held", null));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        profileId: COUNTER.id,
        approvedProfiles: [COUNTER, BAR],
      }),
      switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: BAR.id }),
      getDeviceEquipment,
    });
    await toCounter(el, false);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    await openProfileFromMore(el);
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
      profileId: BAR.id,
    });
    await flush(el);
    await flush(el);
    await flush(el);
    await startCounterBasket(el);
    expect(tenderPay(el).activeReaders).toEqual([]);

    oldAnswer(equipmentOn("held", R1));
    await flush(el);
    await flush(el);

    expect(tenderPay(el).activeReaders).toEqual([]);
    expect(tenderPay(el).cardProvider).toBe("none");
  });

  it("after a poll reports the reader was taken, the pay screen no longer offers it", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOn("held", R1))
      .mockResolvedValue(equipmentOn("held", null, R1));
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment,
    });
    await toCounter(el);
    await flush(el);
    expect(tenderPay(el).activeReaders.map((reader) => reader.id)).toEqual([R1.id]);

    await poll(el);

    expect(tenderPay(el).activeReaders).toEqual([]);
    expect(tenderPay(el).defaultReaderId).toBeUndefined();
    expect(tenderPay(el).cardProvider).toBe("none");
    expect(toast(el).message).toBe(
      t("equipment.taken_person")
        .replace("{item}", R1.name)
        .replace("{device}", "Bar till")
        .replace("{person}", "Ana"),
    );
  });

  it("locking and a different person signing in keep the choices", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R1));
    const setDeviceEquipment = vi.fn();
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(bootOn(R1)),
      getDeviceEquipment,
      setDeviceEquipment,
    });
    await toCounter(el);
    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el);
    await openEquipmentFromMore(el);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
    expect(equipmentDialog(el)!.equipment).toEqual(equipmentOn("held", R1));
    expect(getDeviceEquipment).toHaveBeenCalledTimes(3);
  });

  it.each([{ connected: false }, { connected: true }, { connected: false, failed: true }])(
    "reads hardware once at login and once at a profile switch, showing the new profile’s reader choices (%j)",
    async ({ connected, failed }) => {
      const stream = liveReadFixture();
      const COUNTER = { id: "pr-counter", name: "Counter till" };
      const BAR = { id: "pr-bar", name: "Bar till" };
      const kept = equipmentOn("held", null);
      const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOn("held", R1));
      const { el } = await mountApp({
        ...(connected ? { readLiveEvents: stream.read } : {}),
        getTill: vi
          .fn()
          .mockResolvedValueOnce(bootOn(R1))
          .mockResolvedValue(bootOn(failed ? R2 : R1)),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          profileId: COUNTER.id,
          approvedProfiles: [COUNTER, BAR],
        }),
        switchDeviceProfile: vi.fn().mockResolvedValue({ activeProfileId: BAR.id }),
        getDeviceEquipment,
      });
      await flush(el);
      if (connected) {
        stream.event("ready");
        await flush(el);
      }
      getDeviceEquipment.mockClear();
      await toCounter(el, false);
      expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
      const next = deferred<DeviceEquipment>();
      getDeviceEquipment.mockReturnValueOnce(next.promise);
      await openProfileFromMore(el);
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
        profileId: BAR.id,
      });
      await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(2));
      expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull();
      if (failed) next.reject(new TypeError("Failed to fetch"));
      else next.resolve(kept);
      await flush(el);
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-profile-dialog")).toBeNull();
      expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
      await startCounterBasket(el);
      if (failed) {
        expect(tenderPay(el).activeReaders.map(({ id }) => id)).toEqual([R2.id]);
        return;
      }
      expect(tenderPay(el).activeReaders).toEqual([]);

      counter(el)!.backToCounter();
      await flush(el);
      getDeviceEquipment.mockRejectedValue(new TypeError("Failed to fetch"));
      await openEquipmentFromMore(el);
      await flush(el);

      const shown = equipmentDialog(el)!.equipment!;
      expect(shown).toEqual(kept);
      expect(shown.roles.find((role) => role.role === "receipt")!.chosenId).toBe(PP.id);
      expect(shown.roles.find((role) => role.role === "card_terminal")!.resolved).toBeNull();
    },
  );
});

describe("switching the device's profile from More", () => {
  const COUNTER = { id: "pr-counter", name: "Counter till" };
  const BAR = { id: "pr-bar", name: "Bar till" };
  const identity = {
    deviceId: "till-dev",
    name: "Till 1",
    formFactor: "pos" as const,
    profileId: COUNTER.id,
    kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
    approvedProfiles: [COUNTER, BAR],
  };
  const foodMenu = { id: "cat-food", name: "Comida", isDefault: true };
  const drinksMenu = { id: "cat-drinks", name: "Bebidas", isDefault: false };
  const twoMenus = vi.fn().mockResolvedValue(
    fixtureOffers({
      menus: [foodMenu, drinksMenu],
      products: [
        { ...coffee, menuId: "cat-food", menuName: "Comida" },
        {
          ...coffee,
          id: "cerveza",
          menuItemId: "menu-item-cerveza",
          name: "Cerveza",
          menuId: "cat-drinks",
          menuName: "Bebidas",
        },
      ],
    }),
  );
  const profileDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillProfileDialog>("till-profile-dialog");

  async function openProfile(overrides: Record<string, unknown> = {}, theme?: "light" | "dark") {
    const { el } = await mountApp(
      {
        getDeviceIdentity: vi.fn().mockResolvedValue(identity),
        switchDeviceProfile: vi.fn().mockResolvedValue({
          activeProfileId: BAR.id,
        }),
        ...overrides,
      },
      theme,
    );
    const c = await toCounter(el, false);
    await openProfileFromMore(el);
    await flush(el);
    return { el, c };
  }

  async function scheduleWithProfile(
    note: string,
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    reverted = false,
  ) {
    const { el, c } = await openProfile(
      {
        listMyShifts: vi.fn().mockResolvedValue([]),
        listMySwaps: vi.fn().mockResolvedValue([]),
        listMyAbsences: vi.fn().mockResolvedValue([]),
        requestAbsence: vi.fn().mockResolvedValue(undefined),
        ...overrides,
      },
      theme,
    );
    emit(profileDialog(el)!, "close");
    await flush(el);
    emit(shell(el)!, "show-schedule");
    await flush(el);
    const owner = schedule(el)!;
    const input = owner.shadowRoot!.querySelector<WtInput>(".abs-note")!;
    await input.updateComplete;
    if (note !== "") await userEvent.fill(input.shadowRoot!.querySelector("input")!, note);
    if (reverted) await userEvent.fill(input.shadowRoot!.querySelector("input")!, "");
    await openProfileFromMore(el);
    await flush(el);
    return { el, c, owner, input, href: location.href };
  }

  it("a profile switch protects a staged Schedule request before changing context", async () => {
    const { el, owner, input, href } = await scheduleWithProfile("Family visit");
    const dialog = profileDialog(el)!;
    emit(dialog, "profile-switch", { profileId: BAR.id });
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    expect(question.open).toBe(true);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
    expect(schedule(el)).toBe(owner);
    expect(location.href).toBe(href);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(profileDialog(el)).toBe(dialog);
    expect(input.value).toBe("Family visit");
    expect(schedule(el)).toBe(owner);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();

    emit(dialog, "profile-switch", { profileId: BAR.id });
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => schedule(el)).toBeNull();
    await expect.poll(() => profileDialog(el)).toBeNull();
    expect(currentApi.switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
    expect(currentApi.requestAbsence).not.toHaveBeenCalled();
    expect(currentApi.logout).not.toHaveBeenCalled();
    expect(counter(el)).not.toBeNull();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  it.each(["clean", "reverted"])(
    "a %s Schedule allows the profile switch without asking",
    async (state) => {
      const { el } = await scheduleWithProfile(
        state === "clean" ? "" : "Family visit",
        {},
        undefined,
        state === "reverted",
      );
      emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
      await expect.poll(() => profileDialog(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      expect(currentApi.switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
      expect(currentApi.requestAbsence).not.toHaveBeenCalled();
      expect(counter(el)).not.toBeNull();
    },
  );

  it("keeping the active profile retains the edited Schedule without asking", async () => {
    const { el, owner, input, href } = await scheduleWithProfile("Family visit");
    emit(profileDialog(el)!, "profile-switch", { profileId: COUNTER.id });
    await flush(el);
    expect(profileDialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(schedule(el)).toBe(owner);
    expect(input.value).toBe("Family visit");
    expect(location.href).toBe(href);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
  });

  it("profile refusal for an active basket keeps the Schedule draft without another question", async () => {
    const { el, c, owner, input } = await scheduleWithProfile("Family visit");
    c.store.addProduct(coffee, "2");
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    expect(profileDialog(el)!.notice).toBe("order_open");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(schedule(el)).toBe(owner);
    expect(input.value).toBe("Family visit");
    expect(c.store.lines[0]!.quantity).toBe("2");
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
  });

  it("a profile switch retains a label-only counter basket and its unload protection", async () => {
    const { el, c } = await openProfile();
    const id = c.store.id;
    c.store.label = "Lunch";
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await expect.poll(() => profileDialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(currentApi.switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
    expect(counter(el)!.store.id).toBe(id);
    expect(counter(el)!.store.label).toBe("Lunch");
    expect(counter(el)!.store.lines).toEqual([]);
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
    expect(currentApi.recordSale).not.toHaveBeenCalled();
  });

  it("a profile switch rechecks a basket filled while its leave question was open", async () => {
    const { el, c } = await scheduleWithProfile("Family visit");
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    c.store.addProduct(coffee, "2");
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await flush(el);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("order_open");
    expect(c.store.lines[0]!.quantity).toBe("2");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
  });

  it("disconnect aborts a pending profile leave and cannot send the old switch", async () => {
    const { el } = await scheduleWithProfile("Family visit");
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    el.remove();
    await flush(el);
    question.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });

  for (const locale of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`native profile context Keep/Escape/Discard, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el, owner, input, href } = await scheduleWithProfile(
              "Family visit",
              { getTill: vi.fn().mockResolvedValue({ ...till, locale }) },
              theme,
            );
            expect(currentLocale()).toBe(locale);
            const dialog = profileDialog(el)!;
            await dialog.updateComplete;
            const picker = dialog.shadowRoot!.querySelector<WtCombobox>("wt-combobox")!;
            await chooseOption(picker, BAR.id);
            await dialog.updateComplete;
            const switchHost = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
              "[data-test=profile-switch]",
            )!;
            await switchHost.updateComplete;
            const button = switchHost.shadowRoot!.querySelector("button")!;
            await userEvent.click(button);
            const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
            await expect.poll(() => question.open).toBe(true);
            const keep = question
              .shadowRoot!.querySelector("[data-choice=keep]")!
              .shadowRoot!.querySelector("button")!;
            await expect.poll(() => keep.matches(":focus")).toBe(true);
            await commands.parkPointer();
            await expectNoA11yViolations(question);
            await page.screenshot({
              path: `__screenshots__/w69-profile-context/${locale}-${theme}-${width}-warning.png`,
            });
            await expect
              .poll(() => location.pathname)
              .toBe("/app/tabs/counter/view/schedule/window/2");
            await userEvent.keyboard("{Escape}");
            await expect.poll(() => question.open).toBe(false);
            expect(schedule(el)).toBe(owner);
            expect(input.value).toBe("Family visit");
            await expect.poll(() => location.href).toBe(href);
            await expect.poll(() => button.matches(":focus")).toBe(true);
            await page.screenshot({
              path: `__screenshots__/w69-profile-context/${locale}-${theme}-${width}-kept.png`,
            });
            await userEvent.click(button);
            await expect.poll(() => question.open).toBe(true);
            await question.updateComplete;
            await userEvent.click(
              question
                .shadowRoot!.querySelector("[data-choice=keep]")!
                .shadowRoot!.querySelector("button")!,
            );
            await expect.poll(() => question.open).toBe(false);
            expect(input.value).toBe("Family visit");
            expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
            await userEvent.click(button);
            await expect.poll(() => question.open).toBe(true);
            await question.updateComplete;
            await userEvent.click(
              question
                .shadowRoot!.querySelector("[data-choice=discard]")!
                .shadowRoot!.querySelector("button")!,
            );
            await expect.poll(() => profileDialog(el)).toBeNull();
            expect(currentApi.switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
            expect(currentApi.requestAbsence).not.toHaveBeenCalled();
          } finally {
            await page.viewport(size.width, size.height);
          }
        });

  it("Profile recovery reports a failed setup read and releases the dialog for retry", async () => {
    const { el } = await openProfile();
    vi.mocked(currentApi.getTill).mockRejectedValueOnce(new TypeError("offline"));
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain(t("boot.error")));
    expect(profileDialog(el)).toBeNull();
    expect(lock(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
    await openProfileFromMore(el);
    await flush(el);
    expect(profileDialog(el)!.busy).toBe(false);
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await vi.waitFor(() => expect(profileDialog(el)).toBeNull());
    expect(currentApi.switchDeviceProfile).toHaveBeenCalledTimes(2);
  });
  it("Profile recovery ends a failed switch's line when another profile is chosen, and says it again if that one fails too", async () => {
    const kitchen = { id: "pr-kitchen", name: "Kitchen" };
    const { el } = await openProfile({
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ ...identity, approvedProfiles: [COUNTER, BAR, kitchen] }),
      switchDeviceProfile: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const inDialog = <T extends HTMLElement>(selector: string) =>
      profileDialog(el)!.shadowRoot!.querySelector<T>(selector)!;
    const choose = (id: string) =>
      chooseOption(inDialog<WtCombobox>('wt-combobox[name="profileId"]'), id);
    const said = async () =>
      (await formMessageOf(inDialog("wt-form-actions")))?.textContent?.trim() ?? "";
    const failed = codeMessage("server.internal");

    await choose(kitchen.id);
    inDialog("[data-test=profile-switch]").click();
    await expect.poll(said).toBe(failed);
    await choose(BAR.id);
    await flush(el);
    expect(await said()).toBe("");
    inDialog("[data-test=profile-switch]").click();
    await expect.poll(said).toBe(failed);
    expect(vi.mocked(currentApi.switchDeviceProfile).mock.calls).toEqual([[kitchen.id], [BAR.id]]);
  });
  it.each(["reply", "refusal"] as const)(
    "Profile recovery ignores a switch %s after logout",
    async (answer) => {
      let finish!: (value: { activeProfileId: string }) => void;
      let refuse!: (error: Error) => void;
      const switchDeviceProfile = vi.fn(
        () =>
          new Promise<{ activeProfileId: string }>((resolve, reject) => {
            finish = resolve;
            refuse = reject;
          }),
      );
      const { el } = await openProfile({ switchDeviceProfile });
      const reads = vi.mocked(currentApi.getTill).mock.calls.length;
      emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
      await vi.waitFor(() => expect(switchDeviceProfile).toHaveBeenCalledOnce());
      emit(shell(el)!, "logout");
      await flush(el);
      if (answer === "reply") finish({ activeProfileId: BAR.id });
      else refuse(new TypeError("offline"));
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(counter(el)).toBeNull();
      expect(profileDialog(el)).toBeNull();
      expect(currentApi.getTill).toHaveBeenCalledTimes(reads);
      expect(el.shadowRoot!.textContent).not.toContain(t("boot.error"));
    },
  );
  it.each(["reply", "refusal"] as const)(
    "Profile recovery ignores a setup %s after logout",
    async (answer) => {
      let finish!: (value: Awaited<ReturnType<TillApi["getTill"]>>) => void;
      let refuse!: (error: Error) => void;
      const { el } = await openProfile();
      vi.mocked(currentApi.getTill).mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finish = resolve;
            refuse = reject;
          }),
      );
      emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
      await vi.waitFor(() => expect(currentApi.getTill).toHaveBeenCalledTimes(2));
      emit(shell(el)!, "logout");
      await flush(el);
      if (answer === "reply")
        finish({
          takeawayVat: true,
          ...till,
          venueDisplayName: "Front room",
          formFactor: "pos",
          courses: till.courses.map((course) => ({ ...course, fireNowZoneIds: ["dining"] })),
          clockingAvailable: false,
          receiptLanguages: [],
          activeReaders: [],
          fullInvoices: false,
          themeHash: "theme",
          setupRevision: "switched",
          startingScreen: "show-schedule",
        });
      else refuse(new TypeError("offline"));
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(counter(el)).toBeNull();
      expect(schedule(el)).toBeNull();
      expect(profileDialog(el)).toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain(t("boot.error"));
    },
  );
  it("Profile recovery ignores equipment answered after logout instead of signing the operator back in", async () => {
    const { NFC_EQUIPMENT } = await import("../test/equipment-nfc.js");
    let finish!: (value: DeviceEquipment) => void;
    const getDeviceEquipment = vi.fn().mockResolvedValue(NFC_EQUIPMENT);
    const { el } = await openProfile({ getDeviceEquipment });
    const reads = getDeviceEquipment.mock.calls.length;
    getDeviceEquipment.mockImplementationOnce(
      () =>
        new Promise<DeviceEquipment>((done) => {
          finish = done;
        }),
    );
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1));
    emit(shell(el)!, "logout");
    await flush(el);
    finish(NFC_EQUIPMENT);
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(counter(el)).toBeNull();
    expect(profileDialog(el)).toBeNull();
  });
  it("Bill gate cannot reopen the profile chooser from an identity reply after logout", async () => {
    let finish!: (value: Awaited<ReturnType<TillApi["getDeviceIdentity"]>>) => void;
    const { el } = await openProfile();
    emit(profileDialog(el)!, "close");
    await flush(el);
    vi.mocked(currentApi.getDeviceIdentity).mockImplementationOnce(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    await openProfileFromMore(el);
    await flush(el);
    emit(shell(el)!, "logout");
    await flush(el);
    finish({ ...identity, kitchenScreens: [] });
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(profileDialog(el)).toBeNull();
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
  });
  it("Bill gate sends only one profile switch while its request is pending", async () => {
    let finish!: (value: { activeProfileId: string }) => void;
    const switchDeviceProfile = vi.fn(
      () =>
        new Promise<{ activeProfileId: string }>((done) => {
          finish = done;
        }),
    );
    const { el } = await openProfile({ switchDeviceProfile });
    const dialog = profileDialog(el)!;
    emit(dialog, "profile-switch", { profileId: BAR.id });
    emit(dialog, "profile-switch", { profileId: BAR.id });
    await flush(el);
    expect(switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
    expect(dialog.busy).toBe(true);
    finish({ activeProfileId: BAR.id });
    await vi.waitFor(() => expect(profileDialog(el)).toBeNull());
  });
  it("Bill gate refuses a pending profile change when its chooser closes before discard", async () => {
    const { el, owner } = await scheduleWithProfile("Family visit");
    const chooser = profileDialog(el)!;
    emit(chooser, "profile-switch", { profileId: BAR.id });
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    expect(question.open).toBe(true);
    emit(chooser, "close");
    await flush(el);
    emit(question, "wt-unsaved-choice", { decision: "discard" });
    await flush(el);
    expect(profileDialog(el)).toBeNull();
    expect(schedule(el)).toBe(owner);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
  });
  it("offers no Profile button on a device approved for one profile", async () => {
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({ ...identity, approvedProfiles: [COUNTER] }),
    });
    await toCounter(el, false);
    expect(await profileButtonInMore(el)).toBeNull();
  });

  it("opens on the approved profiles, read again, with the active one chosen", async () => {
    const getDeviceIdentity = vi.fn().mockResolvedValue(identity);
    const { el } = await openProfile({ getDeviceIdentity });
    const dialog = profileDialog(el)!;
    expect(dialog.open).toBe(true);
    expect(dialog.profiles).toEqual([COUNTER, BAR]);
    expect(dialog.activeProfileId).toBe(COUNTER.id);
    expect(dialog.notice).toBeNull();
    expect(getDeviceIdentity).toHaveBeenCalledTimes(3);
  });

  it("shows saved profiles while refreshing and updates the same window", async () => {
    const reply = deferred<typeof identity>();
    const getDeviceIdentity = vi
      .fn()
      .mockResolvedValueOnce(identity)
      .mockResolvedValueOnce(identity)
      .mockReturnValue(reply.promise);
    const { el } = await openProfile({ getDeviceIdentity });
    const dialog = profileDialog(el);
    expect(dialog?.profiles).toEqual([COUNTER, BAR]);
    const renamed = { ...BAR, name: "Terrace" };
    reply.resolve({ ...identity, approvedProfiles: [COUNTER, renamed] });
    await flush(el);
    expect(profileDialog(el)).toBe(dialog);
    expect(dialog!.profiles).toEqual([COUNTER, renamed]);
  });

  it("opens on the profiles last read when reading the device again fails", async () => {
    const getDeviceIdentity = vi
      .fn()
      .mockResolvedValueOnce(identity)
      .mockResolvedValueOnce(identity)
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await openProfile({ getDeviceIdentity });
    const dialog = profileDialog(el)!;
    expect(getDeviceIdentity).toHaveBeenCalledTimes(3);
    expect(dialog.open).toBe(true);
    expect(dialog.profiles).toEqual([COUNTER, BAR]);
    expect(dialog.activeProfileId).toBe(COUNTER.id);
  });

  it("refuses to switch while an order is in progress, sending nothing until it is cleared", async () => {
    const switchDeviceProfile = vi.fn().mockResolvedValue({
      activeProfileId: BAR.id,
    });
    const { el, c } = await openProfile({ switchDeviceProfile });
    c.store.addProduct(coffee, "1");
    await flush(el);
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    expect(switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)!.notice).toBe("order_open");
    expect(c.store.lines).toHaveLength(1);

    c.store.clear();
    await flush(el);
    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    expect(switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
  });

  it("a switch reads the till's setup again and starts again from the zone's default menu, still signed in", async () => {
    const getTill = vi
      .fn()
      .mockResolvedValueOnce(till)
      .mockResolvedValue({ ...till, formFactor: "pos" });
    const { el } = await openProfile({
      listDefaultZoneOffers: twoMenus,
      listZones: vi.fn().mockResolvedValue([zone]),
      getTill,
      getDeviceZones: vi
        .fn()
        .mockResolvedValueOnce({ ...deviceZonesFixture(undefined, ["z1"]), profileId: COUNTER.id })
        .mockResolvedValue({ ...deviceZonesFixture(undefined, ["z1"]), profileId: BAR.id }),
    });
    emit(counter(el)!, "menu-selected", { id: "cat-drinks" });
    await flush(el);
    expect(counter(el)!.selectedMenuId).toBe("cat-drinks");
    const zoneReads = vi.mocked(currentApi.listDefaultZoneOffers).mock.calls.length;

    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    await flush(el);

    expect(currentApi.switchDeviceProfile).toHaveBeenCalledExactlyOnceWith(BAR.id);
    expect(profileDialog(el)).toBeNull();
    expect(getTill).toHaveBeenCalledTimes(2);
    expect((shell(el) as HTMLElement & { formFactor: string }).formFactor).toBe("till");
    expect(vi.mocked(currentApi.listDefaultZoneOffers).mock.calls.length).toBe(zoneReads + 1);
    expect(counter(el)!.selectedMenuId).toBe("cat-food");
    expect(counter(el)).not.toBeNull();
    expect(lock(el)).toBeNull();
    const home = await allZones(el);
    expect(home.querySelector('[data-floor-overview-zone="z1"]')).not.toBeNull();
    expect(home.querySelector('[data-floor-overview-counter="zone-counter"]')).not.toBeNull();
  });

  it("a switch opens the new profile's starting screen, in place of the screen open before it", async () => {
    const getTill = vi
      .fn()
      .mockResolvedValueOnce(till)
      .mockResolvedValue({ ...till, startingScreen: "show-schedule" });
    const { el } = await openProfile({
      getTill,
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    });
    emit(counter(el)!, "show-expo");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();

    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    await flush(el);

    expect(schedule(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-pass-screen")).toBeNull();
  });

  it("a switch to a profile with no starting screen lands on its fixed home", async () => {
    const { el } = await openProfile();
    emit(counter(el)!, "show-expo");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();

    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    await flush(el);

    expect(el.shadowRoot!.querySelector("till-pass-screen")).toBeNull();
    expect(counter(el)).not.toBeNull();
  });

  it("does not leave the dialog busy when a step after the switch throws", async () => {
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      let switched = false;
      const { el } = await openProfile({
        // A device read after the switch that answers nothing makes the profiles step throw.
        // Under an AI agent Vite still prints that rejection, reading `approvedProfiles` of null (A902).
        getDeviceIdentity: vi.fn(async () => (switched ? null : identity)),
        switchDeviceProfile: vi.fn(async () => {
          switched = true;
          return { activeProfileId: BAR.id };
        }),
      });

      emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
      await flush(el);
      await flush(el);

      expect(rejections).toHaveLength(1);
      expect(profileDialog(el)).toBeNull();
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });

  it("a switch to a profile with no starting screen lands on its fixed home even when the screen left is also supported", async () => {
    const withScheduleTab = { formFactor: "pos" as const };
    const { el } = await openProfile({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: withScheduleTab.formFactor }),
    });
    emit(shell(el)!, "show-schedule");
    await flush(el);
    expect(schedule(el)).not.toBeNull();

    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    await flush(el);

    expect(shell(el)!.activeScreen).toBe("counter");
  });

  it("a switch starts at the new profile's starting zone, not the zone the same person left", async () => {
    const zones = ["zone-start", "zone-terrace"].map((id) => ({
      id,
      name: id,
      departmentId: "department-restaurant",
      departmentName: "Restaurant",
      serviceMode: "prepay" as const,
    }));
    const offersIn = async (zoneId: string, menu: string): Promise<ZoneOffers> => {
      const zoneOffers = fixtureOffers({
        menus: [{ id: menu, name: menu, isDefault: true }],
        products: [{ ...coffee, menuId: menu, menuName: menu }],
      });
      zoneOffers.context = { ...zoneOffers.context, zoneId };
      zoneOffers.zones = zones;
      return zoneOffers;
    };
    const listDefaultZoneOffers = vi
      .fn()
      .mockImplementationOnce(() => offersIn("zone-start", "menu-start"))
      .mockImplementation(() => offersIn("zone-bar", "menu-bar"));
    const { el } = await mountApp({
      getDeviceZones: vi
        .fn()
        .mockResolvedValueOnce(deviceZonesFixture(["zone-start", "zone-terrace"]))
        .mockResolvedValue(deviceZonesFixture(["zone-bar"])),
      getDeviceIdentity: vi.fn().mockResolvedValue(identity),
      switchDeviceProfile: vi.fn().mockResolvedValue({
        activeProfileId: BAR.id,
      }),
      listDefaultZoneOffers,
      listZoneOffers: vi.fn((zoneId: string) => offersIn(zoneId, `menu-${zoneId}`)),
    });
    await toCounter(el, false);
    emit(counter(el)!, "counter-zone-selected", { zoneId: "zone-terrace", counterFloor: true });
    await flush(el);
    expect(counter(el)!.selectedServiceZoneId).toBe("zone-terrace");
    await openProfileFromMore(el);
    await flush(el);

    emit(profileDialog(el)!, "profile-switch", { profileId: BAR.id });
    await flush(el);
    await flush(el);

    expect(counter(el)!.selectedServiceZoneId).toBe("zone-bar");
    expect(currentApi.setServiceZone).toHaveBeenLastCalledWith("zone-bar");
    expect(vi.mocked(currentApi.listZoneOffers)).toHaveBeenCalledTimes(1);
  });

  it("a refused switch keeps the dialog open with the refusal and reads nothing again", async () => {
    const getTill = vi.fn().mockResolvedValue(till);
    const { el } = await openProfile({
      getTill,
      switchDeviceProfile: vi.fn().mockRejectedValue({ code: "device_profile.not_admitted" }),
    });
    const dialog = profileDialog(el)!;
    const field = dialog.shadowRoot!.querySelector("wt-combobox")!;
    await chooseOption(field, BAR.id);
    await userEvent.click(
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-switch]")!,
    );
    await flush(el);
    expect(profileDialog(el)).toBe(dialog);
    expect(dialog.notice).toEqual({ code: "device_profile.not_admitted" });
    expect(dialog.busy).toBe(false);
    await expect.poll(() => dialog.shadowRoot!.activeElement).toBe(field);
    expect(getTill).toHaveBeenCalledTimes(1);
  });

  it("choosing the active profile closes the dialog without a request", async () => {
    const { el } = await openProfile();
    emit(profileDialog(el)!, "profile-switch", { profileId: COUNTER.id });
    await flush(el);
    expect(currentApi.switchDeviceProfile).not.toHaveBeenCalled();
    expect(profileDialog(el)).toBeNull();
  });

  describe("the Profile button follows the profiles the device is read to offer", () => {
    let offered: (typeof COUNTER)[];
    const identityReader = () => vi.fn(async () => ({ ...identity, approvedProfiles: offered }));

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** One poll tick: only `setInterval` is faked, so every other wait in the app keeps real time. */
    async function poll(el: TillApp): Promise<void> {
      vi.advanceTimersByTime(15_000);
      await flush(el);
      await flush(el);
    }

    it("appears and goes as a poll reads approvals added and taken away", async () => {
      offered = [COUNTER];
      const { el } = await mountApp({ getDeviceIdentity: identityReader() });
      await toCounter(el, false);
      expect(await profileButtonInMore(el)).toBeNull();

      offered = [COUNTER, BAR];
      await poll(el);
      expect(await profileButtonInMore(el)).not.toBeNull();

      offered = [COUNTER];
      await poll(el);
      expect(await profileButtonInMore(el)).toBeNull();
    });

    it("is gone as soon as a person admitted to no other profile signs in", async () => {
      offered = [COUNTER, BAR];
      const { el } = await mountApp({ getDeviceIdentity: identityReader() });
      await flush(el);
      offered = [COUNTER];
      await toCounter(el, false);
      await flush(el);
      expect(await profileButtonInMore(el)).toBeNull();
    });

    it("shows as soon as a person admitted to another profile signs in after one who was not", async () => {
      offered = [COUNTER, BAR];
      const { el } = await mountApp({ getDeviceIdentity: identityReader() });
      await flush(el);
      offered = [COUNTER];
      await toCounter(el, false);
      await flush(el);
      expect(await profileButtonInMore(el)).toBeNull();

      emit(shell(el)!, "logout");
      await flush(el);
      offered = [COUNTER, BAR];
      emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
      await flush(el);
      await flush(el);
      expect(await profileButtonInMore(el)).not.toBeNull();
    });
  });
});

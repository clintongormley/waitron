import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  FakeNdefReader,
  installNfc,
  NFC_EQUIPMENT,
  PRINTER_ID,
  READER_ID,
} from "../test/equipment-nfc.js";
import {
  till as equipmentTill,
  emit,
  mountEquipmentApp,
  openEquipment,
  signIn,
} from "../test/equipment-app.js";
import type { WtToast } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import type { TillEquipmentDialog } from "./widgets/equipment-dialog.js";
import { TillApi } from "./api/client.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { es } from "./i18n/strings.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { BillPaymentRequest, BillPaymentResult } from "./api/payments-api.js";
import type { DeviceEquipment } from "./api/device-session-api.js";
import { mountWidget } from "./widgets/test-helpers.js";
import {
  balanceOf,
  BAR_PRINTER,
  billOf,
  inDialog,
  deviceSheet,
  openDeviceSheet,
  money,
  paymentOf,
  equipmentItem,
  flush,
  SECOND_READER,
  openTable,
  skipGuestBill,
  resetBillPayDrafts,
  roleOf,
  showBillFooter,
  stubApi,
  takeBillPaymentFromDialog,
  text,
  till,
} from "../test/bill-pay-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => {
  setLocale("en");
  installNfc();
});
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLocale("en");
});

async function reader() {
  await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal).toBeDefined());
  return FakeNdefReader.instances.at(-1)!;
}
const notice = (el: TillApp) => el.shadowRoot!.querySelector<WtToast>("[data-nfc-notice]");

async function signOut(el: TillApp) {
  emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
}

describe("NFC throughout the till", () => {
  it.each([
    ["receipt", "chosen", "Picked up Portable printer for receipts"],
    ["receipt", "resolved", "Picked up Portable printer for receipts"],
    ["payment_slip", "chosen", "Picked up Portable printer for payment slips"],
    ["payment_slip", "resolved", "Picked up Portable printer for payment slips"],
    ["receipt+payment_slip", "chosen", "Picked up Portable printer"],
  ])("an accepted printer scan confirms its %s %s assignment", async (target, source, message) => {
    const stored = {
      roles: NFC_EQUIPMENT.roles.map((role) =>
        target.split("+").includes(role.role)
          ? {
              ...role,
              ...(source === "chosen"
                ? { selection: "item", chosenId: PRINTER_ID, chosen: role.choices[0]! }
                : { resolved: { id: PRINTER_ID, name: "Portable printer", available: true } }),
            }
          : role,
      ),
    };
    const { el } = await mountEquipmentApp({
      setDeviceEquipment: vi.fn().mockResolvedValue(stored),
    });
    await signIn(el);
    (await reader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
    await vi.waitFor(() => expect(notice(el)?.message).toBe(message));
    expect(notice(el)?.tone).toBe("info");
    expect(notice(el)?.duration).toBe(8000);
  });
  it.each([
    ["receipt", es["equipment.picked_up_receipt_only"]],
    ["payment_slip", es["equipment.picked_up_slip_only"]],
  ])("in Spanish, an accepted printer scan names the %s role it set", async (target, message) => {
    const stored = {
      roles: NFC_EQUIPMENT.roles.map((role) =>
        role.role === target
          ? { ...role, selection: "item", chosenId: PRINTER_ID, chosen: role.choices[0]! }
          : role,
      ),
    };
    const setDeviceEquipment = vi.fn().mockResolvedValue(stored);
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el, "es-ES");
    (await reader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
    await vi.waitFor(() =>
      expect(notice(el)?.message).toBe(message.replace("{item}", "Portable printer")),
    );
    expect(notice(el)?.tone).toBe("info");
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    await openEquipment(el);
    expect(notice(el)?.message).toBe(message.replace("{item}", "Portable printer"));
  });
  it.each(["none", "drawer-only"])(
    "an accepted printer scan with %s assignment reports no selected printer role",
    async (assignment) => {
      const stored = {
        roles: NFC_EQUIPMENT.roles.map((role) =>
          assignment === "drawer-only" && role.role === "cash_drawer"
            ? {
                ...role,
                selection: "item",
                chosenId: PRINTER_ID,
                resolved: { id: PRINTER_ID, name: "Portable printer", available: true },
              }
            : role,
        ),
      };
      const setDeviceEquipment = vi.fn().mockResolvedValue(stored);
      const { el } = await mountEquipmentApp({ setDeviceEquipment });
      await signIn(el);
      (await reader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
      await vi.waitFor(() => expect(notice(el)?.message).toBe("No printer role selected."));
      expect(notice(el)?.tone).toBe("info");
      expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
        kind: "printer",
        selection: { id: PRINTER_ID },
        via: "scan",
      });
    },
  );
  it("keeps a tap once the signed-in name is visible while the menu loads", async () => {
    const { el, api, requests } = await mountEquipmentApp();
    const offers = await api.listDefaultZoneOffers();
    let release!: () => void;
    vi.mocked(api.listDefaultZoneOffers).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(offers);
        }),
    );
    await signIn(el);
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(el.shadowRoot!.querySelector("till-shell")!.operatorName).toBe("Ana");
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    expect(requests).toEqual([]);
    release();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it.each(["continue", "cancel"])(
    "holds a tap while a named operator's profile loads, and respects %s",
    async (action) => {
      const identity = {
        deviceId: "nfc-till",
        name: "Terrace handheld",
        formFactor: "pos",
        profileId: "counter",
        approvedProfiles: [
          { id: "counter", name: "Counter", formFactor: "pos" },
          { id: "terrace", name: "Terrace", formFactor: "pos" },
        ],
      };
      const { el, api, requests } = await mountEquipmentApp({
        getDeviceIdentity: vi.fn(async () => identity),
        switchDeviceProfile: vi.fn(async () => {
          identity.profileId = "terrace";
          return { activeProfileId: "terrace" };
        }),
      });
      await signIn(el);
      const offers = await api.listDefaultZoneOffers();
      let release!: () => void;
      vi.mocked(api.listDefaultZoneOffers).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(offers);
          }),
      );
      emit(el.shadowRoot!.querySelector("till-shell")!, "open-profile");
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-profile-dialog")).not.toBeNull(),
      );
      emit(el.shadowRoot!.querySelector("till-profile-dialog")!, "profile-switch", {
        profileId: "terrace",
      });
      await vi.waitFor(() => expect(release).toBeDefined());
      (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
      await el.updateComplete;
      expect(requests).toEqual([]);
      if (action === "cancel") await signOut(el);
      release();
      if (action === "continue") await vi.waitFor(() => expect(requests).toHaveLength(1));
      else {
        await new Promise((resolve) => setTimeout(resolve, 0));
        await signIn(el);
        await el.updateComplete;
        expect(requests).toEqual([]);
        (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
        await vi.waitFor(() => expect(requests).toHaveLength(1));
      }
    },
  );
  it("a failed sign-in equipment read keeps the cached list but displays the server's binding refusal", async () => {
    const calls: unknown[] = [];
    const client = new TillApi("", async (_url, init) => {
      calls.push(JSON.parse(init!.body as string));
      return new Response(
        JSON.stringify({
          error: { code: "device.binding_invalid", params: { field: "cardReaderId" } },
        }),
        { status: 400 },
      );
    });
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(NFC_EQUIPMENT)
      .mockRejectedValue(new TypeError("offline"));
    const { el } = await mountEquipmentApp({
      getDeviceEquipment,
      setDeviceEquipment: client.setDeviceEquipment.bind(client),
    });
    await signIn(el);
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(1));
    await signOut(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await signIn(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(appRefusal(el)).not.toBeNull());
    expect(notice(el)?.open).toBe(false);
    expect(appRefusal(el)?.textContent?.trim()).toBe(codeMessage("device.binding_invalid"));
    expect(calls).toEqual([{ kind: "reader", selection: { id: READER_ID }, via: "scan" }]);
  });
  it.each(["success", "lost answer"])(
    "a late pickup %s refreshes the new operator's displayed reader without an old notice",
    async (outcome) => {
      let stored = NFC_EQUIPMENT;
      let finish!: () => void;
      const getDeviceEquipment = vi.fn(async () => stored);
      const setDeviceEquipment = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            finish = () => {
              stored = {
                roles: NFC_EQUIPMENT.roles.map((role) =>
                  role.role === "card_terminal"
                    ? {
                        ...role,
                        selection: "item",
                        chosenId: READER_ID,
                        chosen: role.choices[0]!,
                        resolved: {
                          id: READER_ID,
                          name: "Portable reader",
                          available: true,
                          provider: "stripe",
                        },
                      }
                    : role,
                ),
              };
              if (outcome === "success") resolve(stored);
              else reject(new TypeError("lost answer"));
            };
          }),
      );
      const { el } = await mountEquipmentApp({ getDeviceEquipment, setDeviceEquipment });
      await signIn(el);
      (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
      (await reader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
      await signOut(el);
      await signIn(el);
      const counter = () =>
        el.shadowRoot!.querySelector<
          HTMLElement & { activeReaders: { id: string; name: string; provider: string }[] }
        >("till-counter-screen")!;
      expect(counter().activeReaders).toEqual([]);
      finish();
      await vi.waitFor(() =>
        expect(counter().activeReaders).toEqual([
          { id: READER_ID, name: "Portable reader", provider: "stripe_terminal" },
        ]),
      );
      expect(notice(el)?.open).toBe(false);
      expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    },
  );
  it("does not send a prior operator's queued tap after another sign-in", async () => {
    let finish!: (value: typeof NFC_EQUIPMENT) => void;
    const setDeviceEquipment = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(NFC_EQUIPMENT);
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el);
    const nfc = await reader();
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
    nfc.read(`waitron-equipment:printer:${PRINTER_ID}`);
    await signOut(el);
    await signIn(el);
    finish(NFC_EQUIPMENT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(notice(el)?.open).toBe(false);
    nfc.read(`waitron-equipment:printer:${PRINTER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
  });
  it("a refusal arriving after logout shows no old operator notice", async () => {
    let refuse!: (error: unknown) => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
    await signOut(el);
    refuse({ code: "reader.payment_in_progress", status: 409 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(notice(el)?.open).toBe(false);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
  });
  it("granting NFC in the dialog ends with one live reader and one selection per tap", async () => {
    const permission = installNfc("prompt");
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    await openEquipment(el);
    const dialog = el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog")!;
    const scan = '[data-equipment-row="card_terminal"] [data-equipment-scan]';
    await vi.waitFor(() => expect(dialog.shadowRoot!.querySelector(scan)).not.toBeNull());
    dialog.shadowRoot!.querySelector<HTMLElement>(scan)!.click();
    await reader();
    Object.assign(permission, { state: "granted" });
    permission.dispatchEvent(new Event("change"));
    await Promise.resolve();
    const live = FakeNdefReader.instances.filter((nfc) => !nfc.signal!.aborted);
    for (const nfc of live) nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect({ live: live.length, requests: requests.length }).toEqual({ live: 1, requests: 1 });
  });
  it("an identical pickup gives a fresh notice countdown", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(NFC_EQUIPMENT);
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el);
    const nfc = await reader();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      nfc.read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(notice(el)?.open).toBe(true));
      vi.advanceTimersByTime(4000);
      nfc.read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
      await el.updateComplete;
      await notice(el)!.updateComplete;
      vi.advanceTimersByTime(4000);
      await el.updateComplete;
      await notice(el)!.updateComplete;
      expect(notice(el)?.open).toBe(true);
      expect(notice(el)?.message).toBe("Picked up Portable reader");
    } finally {
      vi.useRealTimers();
    }
  });
  it("counts a valid equipment tap as activity, while passive permission updates do not", async () => {
    const permission = installNfc();
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const interaction = vi.spyOn(el.sessionActivity, "noteInteraction");
    permission.dispatchEvent(new Event("change"));
    expect(interaction).not.toHaveBeenCalled();
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(interaction).toHaveBeenCalledTimes(1);
  });
  it("a repeated permission grant leaves only one reader dispatching a tap", async () => {
    const permission = installNfc();
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const nfc = await reader();
    permission.dispatchEvent(new Event("change"));
    permission.dispatchEvent(new Event("change"));
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(FakeNdefReader.instances).toHaveLength(1);
  });

  it.each(["prompt", "denied"] as const)(
    "does not request NFC permission on load when %s; a later grant starts listening",
    async (state) => {
      const permission = installNfc(state);
      const { el, requests } = await mountEquipmentApp();
      await signIn(el);
      expect(FakeNdefReader.instances).toEqual([]);
      expect(notice(el)?.open).toBe(false);
      Object.assign(permission, { state: "granted" });
      permission.dispatchEvent(new Event("change"));
      (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    },
  );
  it("on a browser without Web NFC the equipment dialog keeps its dropdowns", async () => {
    vi.stubGlobal("NDEFReader", undefined);
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    await openEquipment(el);
    const dialog = el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog")!;
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelectorAll("wt-combobox")).toHaveLength(3);
    expect(dialog.shadowRoot!.querySelector("[data-equipment-nfc]")).toBeNull();
    expect(requests).toEqual([]);
    expect(FakeNdefReader.instances).toEqual([]);
  });
  it("a permission query failure leaves QR and the dropdown available", async () => {
    vi.mocked(navigator.permissions.query).mockRejectedValue(new TypeError("unsupported"));
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    await openEquipment(el);
    const dialog = el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog")!;
    expect(dialog.shadowRoot!.querySelectorAll("wt-combobox")).toHaveLength(3);
    expect(FakeNdefReader.instances).toEqual([]);
    expect(requests).toEqual([]);
  });
  it("revoking permission stops the reader and re-granting serves another tap", async () => {
    const permission = installNfc();
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const old = await reader();
    Object.assign(permission, { state: "denied" });
    permission.dispatchEvent(new Event("change"));
    expect(old.signal!.aborted).toBe(true);
    old.read(`waitron-equipment:reader:${READER_ID}`);
    expect(requests).toEqual([]);
    Object.assign(permission, { state: "granted" });
    permission.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(FakeNdefReader.instances).toHaveLength(2));
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("a permission answer after removal cannot start a reader", async () => {
    let answer!: (status: PermissionStatus) => void;
    vi.mocked(navigator.permissions.query).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { el, requests } = await mountEquipmentApp();
    el.remove();
    answer(Object.assign(new EventTarget(), { state: "granted" }) as PermissionStatus);
    await el.updateComplete;
    await Promise.resolve();
    expect(FakeNdefReader.instances).toEqual([]);
    expect(requests).toEqual([]);
  });
  it("removing and reattaching the till aborts the old scan and starts a fresh one", async () => {
    const { el, host, requests } = await mountEquipmentApp();
    await signIn(el);
    const old = await reader();
    el.remove();
    expect(old.signal!.aborted).toBe(true);
    old.read(`waitron-equipment:reader:${READER_ID}`);
    expect(requests).toEqual([]);
    host.append(el);
    await vi.waitFor(() => expect(FakeNdefReader.instances).toHaveLength(2));
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("an old scan rejection cannot replace the next scan's success notice", async () => {
    let refuse!: (error: Error) => void;
    FakeNdefReader.scanResult = () =>
      new Promise((_resolve, reject) => {
        refuse = reject;
      });
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    await reader();
    const refuseGlobal = refuse;
    await openEquipment(el);
    FakeNdefReader.scanResult = () => Promise.resolve();
    emit(el.shadowRoot!.querySelector("till-equipment-dialog")!, "close");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-equipment-dialog")).toBeNull(),
    );
    const current = await reader();
    current.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await vi.waitFor(() => expect(notice(el)?.message).toBe("Picked up Portable reader"));
    refuseGlobal(new DOMException("late", "NotReadableError"));
    await Promise.resolve();
    await el.updateComplete;
    expect(notice(el)?.message).toBe("Picked up Portable reader");
  });
  it("does not start scanning while the document is hidden", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    expect(FakeNdefReader.instances).toEqual([]);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("canonicalises uppercase ids and uses UTF-8 when the tag has no encoding", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID.toUpperCase()}`, "text", "");
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(JSON.parse(requests[0]!.init.body as string)).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
  });
  it("a sticker with two equipment text records changes no assignment", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const nfc = await reader();
    nfc.dispatchEvent(
      Object.assign(new Event("reading"), {
        message: {
          records: [
            {
              recordType: "text",
              data: new DataView(
                new TextEncoder().encode(`waitron-equipment:reader:${READER_ID}`).buffer,
              ),
            },
            {
              recordType: "text",
              data: new DataView(
                new TextEncoder().encode(`waitron-equipment:printer:${PRINTER_ID}`).buffer,
              ),
            },
          ],
        },
      }),
    );
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent?.trim()).toBe(t("equipment.nfc_not_ours")),
    );
    expect(requests).toEqual([]);
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("ignores an unavailable sticker while signed out but checks it on a fresh tap", async () => {
    const { el, requests } = await mountEquipmentApp({
      getTill: vi.fn().mockResolvedValue({ ...equipmentTill, capabilities: ["take-orders"] }),
    });
    const tap = async () => (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await tap();
    await signIn(el);
    await flush(el);
    expect(appRefusal(el)).toBeNull();
    expect(requests).toEqual([]);
    await tap();
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent).toContain(t("equipment.scan_not_available")),
    );
    expect(requests).toEqual([]);
  });
  it.each(["rejection", "constructor", "synchronous scan"])(
    "contains a reader-start %s and resumes after returning to the foreground",
    async (failure) => {
      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      const { el, requests } = await mountEquipmentApp();
      await signIn(el);
      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      if (failure === "rejection")
        FakeNdefReader.scanResult = () =>
          Promise.reject(new DOMException("unavailable", "NotReadableError"));
      if (failure === "synchronous scan")
        FakeNdefReader.scanResult = () => {
          throw new DOMException("unavailable", "NotReadableError");
        };
      if (failure === "constructor")
        vi.stubGlobal(
          "NDEFReader",
          class {
            constructor() {
              throw new DOMException("unavailable", "NotReadableError");
            }
          },
        );
      visibility.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() =>
        expect(appRefusal(el)?.textContent?.trim()).toContain("NFC is not available"),
      );
      expect(requests).toEqual([]);
      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      FakeNdefReader.scanResult = () => Promise.resolve();
      vi.stubGlobal("NDEFReader", FakeNdefReader);
      visibility.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      const nfc = await reader();
      expect(nfc.signal!.aborted).toBe(false);
      nfc.read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    },
  );
  it("a tap after sign-out stays ignored when an old equipment read answers", async () => {
    let answer!: (value: typeof NFC_EQUIPMENT) => void;
    const getDeviceEquipment = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      )
      .mockResolvedValue(NFC_EQUIPMENT);
    const { el, requests } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await signOut(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    answer(NFC_EQUIPMENT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requests).toEqual([]);
    await signIn(el);
    await flush(el);
    expect(requests).toEqual([]);
  });
  it.each([
    ["en-GB", "Picked up Portable reader"],
    ["es-ES", es["equipment.picked_up"].replace("{item}", "Portable reader")],
  ])(
    "announces a successful pickup in %s without leaving the current screen",
    async (locale, message) => {
      const { el } = await mountEquipmentApp();
      await signIn(el, locale);
      (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(notice(el)?.message).toBe(message));
      expect(notice(el)?.open).toBe(true);
      expect(notice(el)?.tone).toBe("info");
      expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    },
  );
  it.each([
    ["not-equipment", "text", "utf-8", "equipment.nfc_not_ours"],
    [`waitron-equipment:drawer:${PRINTER_ID}`, "text", "utf-8", "equipment.nfc_not_ours"],
    [`waitron-equipment:reader:${READER_ID}`, "url", "utf-8", "equipment.nfc_not_ours"],
    [`waitron-equipment:reader:${READER_ID}`, "text", "invalid-encoding", "equipment.nfc_not_ours"],
    [
      "waitron-equipment:reader:c45f83b1-3333-4333-8333-333333333333",
      "text",
      "utf-8",
      "equipment.scan_not_available",
    ],
  ] as const)(
    "refuses %s/%s without a request and accepts a later valid label",
    async (text, type, encoding, key) => {
      const { el, requests } = await mountEquipmentApp();
      await signIn(el);
      const nfc = await reader();
      nfc.read(text, type, encoding);
      await vi.waitFor(() => expect(appRefusal(el)?.textContent?.trim()).toBe(t(key)));
      expect(requests).toEqual([]);
      nfc.read(`waitron-equipment:reader:${READER_ID}`);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    },
  );
  it.each([
    ["en-GB", "That sticker could not be read as Waitron hardware."],
    ["es-ES", es["equipment.nfc_not_ours"]],
  ] as const)("says it did not recognise a sticker (%s)", async (locale, words) => {
    const { el } = await mountEquipmentApp();
    await signIn(el, locale);
    const nfc = await reader();
    nfc.read("not-equipment");
    await vi.waitFor(() => expect(appRefusal(el)?.textContent?.trim()).toBe(words));
    expect(appRefusal(el)?.textContent?.trim()).toContain("hardware");
  });
  it("floats a non-sticker refusal on the Counter list too", async () => {
    const { el } = await mountEquipmentApp();
    await signIn(el);
    Object.assign(el, { errorKey: "held.stale" });
    await expect
      .poll(() =>
        el.shadowRoot!.querySelector("[data-refusal-stack] wt-banner")?.textContent?.trim(),
      )
      .toBe(t("held.stale"));
    const bar = el
      .shadowRoot!.querySelector("till-counter-screen")!
      .shadowRoot!.querySelector("till-counter-floor")!
      .shadowRoot!.querySelector(".new-order")!;
    const stack = el.shadowRoot!.querySelector("[data-refusal-stack]")!;
    expect(bar.getBoundingClientRect().top - stack.getBoundingClientRect().bottom).toBeCloseTo(
      8,
      0,
    );
  });
  it("a Waitron tag the Counter cannot use produces a floating refusal without a pick", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const nfc = await reader();
    const box = () => el.shadowRoot!.querySelector("[data-refusal-stack] wt-banner");

    nfc.read("not-a-waitron-tag");
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent?.trim()).toBe(t("equipment.nfc_not_ours")),
    );
    expect(notice(el)?.open).toBe(false);

    nfc.read("waitron-equipment:printer:c45f83b1-3333-4333-8333-333333333333");
    await expect
      .poll(() => box()?.textContent ?? "", { timeout: 1_000 })
      .toContain("That hardware is not available on this device.");
    expect(notice(el)?.open).toBe(false);
    expect(requests).toEqual([]);
    el.shadowRoot!.querySelector<HTMLElement>(".app")!.click();
    await el.updateComplete;
    expect(box()).not.toBeNull();
    await page.getByRole("button", { name: t("refusal.close_message"), exact: true }).click();
    await expect.poll(box).toBeNull();

    nfc.read("waitron-equipment:printer:c45f83b1-3333-4333-8333-333333333333");
    await expect.poll(box).not.toBeNull();
    await page.getByRole("button", { name: "New order", exact: true }).click();
    await expect
      .element(page.getByText("That hardware is not available on this device.", { exact: true }))
      .not.toBeInTheDocument();
  });
  it("a reading error changes no assignment and keeps listening", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const nfc = await reader();
    nfc.dispatchEvent(new Event("readingerror"));
    await vi.waitFor(() =>
      expect(appRefusal(el)?.textContent?.trim()).toContain("could not be read"),
    );
    expect(requests).toEqual([]);
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it.each([
    "reader.payment_in_progress",
    "device.binding_invalid",
    "reader.not_found",
    "session.required",
  ])("shows the real client's HTTP refusal %s and allows the next tap", async (code) => {
    let accept = false;
    const client = new TillApi("", async () =>
      accept
        ? new Response(JSON.stringify(NFC_EQUIPMENT))
        : new Response(JSON.stringify({ error: { code, params: {} } }), { status: 409 }),
    );
    const { el } = await mountEquipmentApp({
      setDeviceEquipment: client.setDeviceEquipment.bind(client),
    });
    await signIn(el);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(appRefusal(el)).not.toBeNull());
    expect(notice(el)?.open).toBe(false);
    expect(appRefusal(el)?.textContent?.trim()).toBe(codeMessage(code));
    expect(el.shadowRoot!.querySelector("till-equipment-dialog")).toBeNull();
    accept = true;
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(notice(el)?.message).toBe("Picked up Portable reader"));
    expect(appRefusal(el)).toBeNull();
  });
  it.each(["stored", "refused"])("a tap in the Equipment window that is %s", async (outcome) => {
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise((resolve, reject) => {
          answer = () =>
            outcome === "stored"
              ? resolve(NFC_EQUIPMENT)
              : reject({ code: "device.binding_invalid", status: 400, field: "cardReaderId" });
        }),
    );
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el);
    await openEquipment(el);
    const dialog = el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog")!;
    const said = () =>
      dialog.shadowRoot!.querySelector("[data-equipment-nfc-message]")!.textContent!.trim();
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.querySelector("[data-equipment-nfc]")).not.toBeNull(),
    );
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
    expect(said()).toBe(t("equipment.nfc_hint"));
    answer();
    if (outcome === "stored")
      await vi.waitFor(() => expect(said()).toBe("Picked up Portable reader"));
    else {
      await vi.waitFor(() => expect(dialog.error?.code).toBe("device.binding_invalid"));
      await dialog.updateComplete;
      expect(said()).toBe(t("equipment.nfc_hint"));
    }
    expect(notice(el)?.open).toBe(false);
  });
  it("the dialog owns NFC while open and QR pauses both readers", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const global = await reader();
    await openEquipment(el);
    const dialog = el.shadowRoot!.querySelector<TillEquipmentDialog>("till-equipment-dialog")!;
    await vi.waitFor(() => expect(global.signal!.aborted).toBe(true));
    const own = await reader();
    expect(own).not.toBe(global);
    global.read(`waitron-equipment:reader:${READER_ID}`);
    expect(requests).toEqual([]);
    dialog
      .shadowRoot!.querySelector<HTMLElement>(
        '[data-equipment-row="receipt"] [data-equipment-scan]',
      )!
      .click();
    await dialog.updateComplete;
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("refused", "NotAllowedError"),
    );
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-equipment-qr]")!.click();
    await dialog.updateComplete;
    expect(own.signal!.aborted).toBe(true);
    own.read(`waitron-equipment:printer:${PRINTER_ID}`);
    expect(requests).toEqual([]);
    const cancel = dialog.shadowRoot!.querySelector<HTMLElement>("[data-equipment-dismiss]")!;
    cancel.click();
    await dialog.updateComplete;
    cancel.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-equipment-dialog")).toBeNull(),
    );
    const resumed = await reader();
    expect(resumed).not.toBe(own);
    resumed.read(`waitron-equipment:printer:${PRINTER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("backgrounding aborts NFC and returning starts it again", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    const old = await reader();
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(old.signal!.aborted).toBe(true);
    old.read(`waitron-equipment:reader:${READER_ID}`);
    expect(requests).toEqual([]);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(FakeNdefReader.instances).toHaveLength(2));
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  it("a queued tap is discarded when its operator signs out", async () => {
    let finish!: (value: typeof NFC_EQUIPMENT) => void;
    const setDeviceEquipment = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(NFC_EQUIPMENT);
    const { el } = await mountEquipmentApp({ setDeviceEquipment });
    await signIn(el);
    const nfc = await reader();
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
    nfc.read(`waitron-equipment:printer:${PRINTER_ID}`);
    await signOut(el);
    finish(NFC_EQUIPMENT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(notice(el)?.open).toBe(false);
    await signIn(el);
    expect(setDeviceEquipment).toHaveBeenCalledTimes(1);
    nfc.read(`waitron-equipment:printer:${PRINTER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
  });
  it.each([
    ["reader", READER_ID],
    ["printer", PRINTER_ID],
  ])(
    "picks up a registered %s outside the equipment dialog through the authenticated scan PUT",
    async (kind, id) => {
      const { el, requests } = await mountEquipmentApp();
      await signIn(el);
      (await reader()).read(`waitron-equipment:${kind}:${id}`);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]!.url).toBe("/api/device/equipment");
      expect(requests[0]!.init.method).toBe("PUT");
      expect(requests[0]!.init.credentials).toBe("include");
      expect(JSON.parse(requests[0]!.init.body as string)).toEqual({
        kind,
        selection: { id },
        via: "scan",
      });
      expect(el.shadowRoot!.querySelector("till-equipment-dialog")).toBeNull();
    },
  );
  it("continues listening on the schedule screen", async () => {
    const { el, requests } = await mountEquipmentApp();
    await signIn(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "show-schedule");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-schedule-screen")).not.toBeNull(),
    );
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(JSON.parse(requests[0]!.init.body as string)).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
  });
  it("ignores a lock screen sticker until tapped again after sign-in", async () => {
    const { el, requests } = await mountEquipmentApp();
    (await reader()).dispatchEvent(new Event("readingerror"));
    await flush(el);
    expect(appRefusal(el)).toBeNull();
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await el.updateComplete;
    expect(requests).toEqual([]);
    expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
    await signIn(el);
    await flush(el);
    expect(requests).toEqual([]);
    expect(notice(el)?.open).toBe(false);
    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(JSON.parse(requests[0]!.init.body as string)).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
  });
});

describe("the pay sheet's NFC button", () => {
  const THIRD_READER = equipmentItem(READER_ID, "Lector 3", { portable: true, provider: "sumup" });
  const equipment: DeviceEquipment = {
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER]),
    ],
  };

  async function phoneApp(overrides: Record<string, unknown> = {}) {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipment),
      setDeviceEquipment: vi.fn().mockResolvedValue(equipment),
      ...overrides,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    const order = await openTable(el);
    await showBillFooter(order);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flush(el);
    await skipGuestBill(el);
    return { el, api };
  }

  const sheet = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-bill-pay-dialog, till-presented-pay-dialog",
    )!;
  const nfcButton = async (el: TillApp) =>
    (await openDeviceSheet(el)).shadowRoot!.querySelector<HTMLElement>("[data-pay-nfc]");
  /** The sheet's notice: in Pay's device sheet while it is open, else in the pay sheet. */
  const payNotice = (el: TillApp) =>
    deviceSheet(el)?.shadowRoot!.querySelector("[data-pay-notice]") ??
    sheet(el).shadowRoot!.querySelector("[data-pay-notice]");

  beforeEach(() => resetBillPayDrafts());

  it("the pay sheet's NFC button ends with one live reader and one selection per tap", async () => {
    const permission = installNfc("prompt");
    const { el, api } = await phoneApp();
    expect(FakeNdefReader.instances).toEqual([]);
    const button = await nfcButton(el);
    expect(button).not.toBeNull();

    button!.click();
    // Still inside the press: the browser ties the permission prompt to this click.
    expect(FakeNdefReader.instances).toHaveLength(1);
    expect(FakeNdefReader.instances[0]!.signal?.aborted).toBe(false);

    Object.assign(permission, { state: "granted" });
    permission.dispatchEvent(new Event("change"));
    await flush(el);
    const live = FakeNdefReader.instances.filter((nfc) => !nfc.signal!.aborted);
    expect(live).toHaveLength(1);
    expect(await nfcButton(el)).toBeNull();
    expect(text(payNotice(el))).toBe(t("equipment.nfc_hint"));
    expect(payNotice(el)!.getAttribute("role")).toBe("status");

    live[0]!.read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);
    expect(vi.mocked(api.setDeviceEquipment)).toHaveBeenCalledOnce();
  });

  it("a tap while a card is at the reader is picked up, and the waiting view keeps naming the reader the payment was sent to", async () => {
    installNfc("granted");
    let answer!: (result: BillPaymentResult) => void;
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillPaymentResult>((done) => (answer = done)))
      .mockImplementation(() => new Promise<BillPaymentResult>(() => {}));
    const withThirdReader: DeviceEquipment = {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", THIRD_READER, [SECOND_READER, THIRD_READER]),
      ],
    };
    const { el, api } = await phoneApp({
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "120.00",
        tip: "0.00",
        change: null,
        charged: "120.00",
      }),
      takeBillPayment,
      setDeviceEquipment: vi.fn().mockResolvedValue(withThirdReader),
    });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    const waiting = () =>
      inDialog(el, "till-card-waiting") as
        (HTMLElement & { updateComplete: Promise<unknown> }) | null;
    await vi.waitFor(() => expect(waiting()).not.toBeNull());

    (await reader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);
    expect(vi.mocked(api.setDeviceEquipment)).toHaveBeenCalledOnce();
    await waiting()!.updateComplete;
    expect(text(waiting()!.shadowRoot!.querySelector("[data-pay-waiting-amount]"))).toBe(
      money("120.00"),
    );
    expect(text(waiting()!.shadowRoot!.querySelector("[data-pay-waiting-reader]"))).toBe(
      "Lector 2",
    );
    expect(text(inDialog(el, "[data-pay-notice]"))).toBe(
      t("equipment.picked_up").replace("{item}", "Lector 3"),
    );

    answer({
      outcome: "declined",
      payment: paymentOf({ method: "card", entry: "reader", state: "failed" }),
      balance: balanceOf(),
    });
    await flush(el);
    expect(waiting()).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_declined"));
    await vi.waitFor(() => expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe("Try again"));
    await takeBillPaymentFromDialog(el);
    const sent = takeBillPayment.mock.calls.map(([, request]) => request as BillPaymentRequest);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ readerId: "r2" });
    expect(sent[1]).toMatchObject({ readerId: READER_ID });
    expect(sent[1]!.submissionId).not.toBe(sent[0]!.submissionId);
  });

  it("a presented bill's sheet asks for NFC from its row too", async () => {
    installNfc("prompt");
    const { el } = await phoneApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
    });
    expect(sheet(el).localName).toBe("till-presented-pay-dialog");
    (await nfcButton(el))!.click();
    expect(FakeNdefReader.instances).toHaveLength(1);
    expect(FakeNdefReader.instances[0]!.signal?.aborted).toBe(false);
  });

  it("a permission grant after Pay closes leaves no tap hint over the order", async () => {
    const permission = installNfc("prompt");
    const { el } = await phoneApp();
    (await nfcButton(el))!.click();
    emit(sheet(el), "bill-pay-close");
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    Object.assign(permission, { state: "granted" });
    permission.dispatchEvent(new Event("change"));
    await flush(el);
    expect(notice(el)?.open).toBe(false);
  });

  it("a second press while the prompt is up starts no second scan", async () => {
    installNfc("prompt");
    FakeNdefReader.scanResult = () => new Promise(() => {});
    const { el } = await phoneApp();
    const button = (await nfcButton(el))!;
    button.click();
    button.click();
    expect(FakeNdefReader.instances).toHaveLength(1);
  });

  it("a refused prompt takes the button away", async () => {
    installNfc("prompt");
    FakeNdefReader.scanResult = () =>
      Promise.reject(new DOMException("refused", "NotAllowedError"));
    const { el } = await phoneApp();
    (await nfcButton(el))!.click();
    await flush(el);
    expect(await nfcButton(el)).toBeNull();
  });

  it("NFC already granted when the till starts shows no button and no hint", async () => {
    installNfc("granted");
    const { el } = await phoneApp();
    expect(await nfcButton(el)).toBeNull();
    expect(payNotice(el)).toBeNull();
  });

  it("a grant the button did not ask for shows no hint", async () => {
    const permission = installNfc("prompt");
    const { el } = await phoneApp();
    expect(await nfcButton(el)).not.toBeNull();
    Object.assign(permission, { state: "granted" });
    permission.dispatchEvent(new Event("change"));
    await flush(el);
    expect(await nfcButton(el)).toBeNull();
    expect(FakeNdefReader.instances.filter((nfc) => !nfc.signal!.aborted)).toHaveLength(1);
    expect(payNotice(el)).toBeNull();
  });

  it("a denied permission never shows the button", async () => {
    installNfc("denied");
    const { el } = await phoneApp();
    expect(await nfcButton(el)).toBeNull();
  });

  it("a browser without Web NFC never shows the button", async () => {
    vi.stubGlobal("NDEFReader", undefined);
    const { el } = await phoneApp();
    expect(await nfcButton(el)).toBeNull();
  });
});

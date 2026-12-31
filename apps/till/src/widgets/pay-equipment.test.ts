import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { page, userEvent } from "vitest/browser";
import type { WtCombobox } from "@waitron/ui";
import { cleanupWidgets, mountWidget, shownOptions, tokenColour } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { payNotice, payNoticeStyles } from "./pay-equipment.js";
import type { TillPayEquipment } from "./pay-equipment.js";
import type { DeviceEquipment, EquipmentItem, RoleEquipment } from "../api/device-session-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es"));

function item(id: string, name: string, extra: Partial<EquipmentItem> = {}): EquipmentItem {
  return { id, name, portable: false, available: true, busy: false, heldBy: null, ...extra };
}

const L1 = item("r1", "Reader 1", { portable: true, provider: "sumup" });
const L2 = item("r2", "Reader 2", { portable: true, provider: "sumup" });
const L3 = item("r3", "Reader 3", { portable: true, provider: "sumup", busy: true });
const HELD = item("r4", "Reader 4", {
  portable: true,
  provider: "sumup",
  heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: "Marc" },
});
const BAR_PRINTER = item("p1", "Bar");
const TERRACE_PRINTER = item("p2", "Terrace");

function role(name: RoleEquipment["role"], overrides: Partial<RoleEquipment> = {}): RoleEquipment {
  return {
    role: name,
    selection: "default",
    chosenId: null,
    resolved: null,
    chosen: null,
    default: null,
    choices: [],
    ...overrides,
  };
}

const chosen = (it: EquipmentItem, choices: EquipmentItem[]): Partial<RoleEquipment> => ({
  selection: "item",
  chosenId: it.id,
  chosen: it,
  resolved: { id: it.id, name: it.name, available: it.available, provider: it.provider },
  choices,
});
const byDefault = (it: EquipmentItem, choices: EquipmentItem[]): Partial<RoleEquipment> => ({
  selection: "default",
  default: it,
  resolved: { id: it.id, name: it.name, available: it.available, provider: it.provider },
  choices,
});

function equipment(
  receipt: Partial<RoleEquipment> = chosen(BAR_PRINTER, [BAR_PRINTER, TERRACE_PRINTER]),
  reader: Partial<RoleEquipment> = chosen(L2, [L2, L1, L3, HELD]),
): DeviceEquipment {
  return {
    roles: [
      role("receipt", receipt),
      role("payment_slip"),
      role("cash_drawer"),
      role("invoice"),
      role("card_terminal", reader),
    ],
  };
}

async function mount(props: Partial<TillPayEquipment> = {}): Promise<TillPayEquipment> {
  const { el } = await mountWidget<TillPayEquipment>("till-pay-equipment", {
    equipment: equipment(),
    ...props,
  });
  return el;
}

const q = <T extends Element = HTMLElement>(el: TillPayEquipment, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const summary = (el: TillPayEquipment) =>
  q(el, "[data-pay-equipment-summary]")!.textContent!.replace(/\s+/g, " ").trim();
const box = (el: TillPayEquipment, name: string) =>
  q<WtCombobox>(el, `wt-combobox[name="${name}"]`);
const note = (el: TillPayEquipment, role: string) =>
  q(el, `[data-pay-note="${role}"]`)?.textContent!.trim();
const disabledOf = (node: Element | null) => (node as unknown as { disabled: boolean }).disabled;

function events<T>(el: TillPayEquipment, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

/** Opens the drop-down and clicks the row labelled `label` as a person would. */
async function pick(combobox: WtCombobox, label: string): Promise<void> {
  const trigger = combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!;
  await userEvent.click(trigger);
  await combobox.updateComplete;
  const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
    (each) => each.textContent!.trim().startsWith(label),
  );
  if (!option) throw new Error(`no option ${label}`);
  await userEvent.click(option);
  await combobox.updateComplete;
}

it("draws a sticker's notice in the device sheet's look: body text on the ready tint, with a check", async () => {
  class NoticeHost extends LitElement {
    static override styles = [payNoticeStyles];
    override render() {
      return payNotice({ message: "Reader 2", tone: "info" });
    }
  }
  customElements.define("notice-host", NoticeHost);
  const { el } = await mountWidget<NoticeHost>("notice-host", {});
  const line = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-notice]")!;
  const tint = tokenColour(el.shadowRoot!, "--wt-color-tab-ready-tint");
  expect(getComputedStyle(line).backgroundColor).toBe(tint);
  expect(getComputedStyle(line).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-text"));
  expect(line.querySelector('wt-icon[name="check"]')).not.toBeNull();
});

describe("till-pay-equipment", () => {
  describe("closed summary", () => {
    it("names the reader and where the ticket prints", async () => {
      const el = await mount();
      expect(q(el, "[data-pay-equipment-heading]")!.textContent!.trim()).toBe("Lector e impresora");
      expect(summary(el)).toBe("Reader 2 · ticket en Bar");
      expect(q(el, "[data-pay-equipment-summary] b")!.textContent).toBe("Reader 2");
      expect(box(el, "cardReaderId")).toBeNull();
    });

    it("names the printer when it follows the profile", async () => {
      const el = await mount({
        equipment: equipment(
          byDefault(TERRACE_PRINTER, [BAR_PRINTER, TERRACE_PRINTER]),
          byDefault(L1, [L1]),
        ),
      });
      expect(summary(el)).toBe("Reader 1 · ticket en Terrace");
    });

    it("says sin ticket when the profile names no printer, sin lector without a reader", async () => {
      const el = await mount({ equipment: equipment({}, {}) });
      expect(summary(el)).toBe("sin lector · sin ticket");
    });

    it("says sin lector for a switched-off reader, sin impresora for a switched-off printer", async () => {
      const off = item("p1", "Bar", { available: false });
      const offReader = item("r2", "Reader 2", { available: false, provider: "sumup" });
      const el = await mount({
        equipment: equipment(chosen(off, [BAR_PRINTER]), chosen(offReader, [L1])),
      });
      expect(summary(el)).toBe("sin lector · sin impresora");
    });

    it("says sin impresora when printers are listed but none is set", async () => {
      const el = await mount({ equipment: equipment({ choices: [BAR_PRINTER] }) });
      expect(summary(el)).toBe("Reader 2 · sin impresora");
    });

    it("leaves one line beside the practice reader while the printer loads", async () => {
      const el = await mount({ fixedReader: { name: "Test reader" } });
      el.style.width = "520px";
      const height = el.offsetHeight;
      el.equipment = null;
      await el.updateComplete;
      await expect.poll(() => q(el, "wt-placeholder")).toBeTruthy();
      expect(el.offsetHeight).toBe(height);
      expect(q(el, "wt-placeholder")!.getBoundingClientRect().left).toBeGreaterThan(
        q(el, "[data-pay-equipment-summary] b")!.getBoundingClientRect().right,
      );
    });

    it("keeps the same wait when the equipment row opens, until the choices arrive", async () => {
      const el = await mount();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        el.equipment = null;
        await el.updateComplete;
        expect(summary(el)).toBe("");
        expect(q(el, "wt-placeholder")).toBeNull();
        await vi.advanceTimersByTimeAsync(300);
        expect(q(el, "wt-placeholder")).not.toBeNull();
        el.open = true;
        await el.updateComplete;
        expect(q(el, "wt-placeholder")).not.toBeNull();
        expect(box(el, "cardReaderId")).toBeNull();
        expect(box(el, "receiptPrinterId")).toBeNull();
        await vi.advanceTimersByTimeAsync(4700);
        expect(q(el, '[data-stage="waiting"]')).not.toBeNull();
        el.equipment = equipment();
        await el.updateComplete;
        expect(q(el, "wt-placeholder")).toBeNull();
        expect(q(el, '[data-stage="waiting"]')).toBeNull();
        expect(box(el, "cardReaderId")).not.toBeNull();
        expect(box(el, "receiptPrinterId")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("reads in English", async () => {
      setLocale("en");
      const el = await mount({
        equipment: equipment(byDefault(TERRACE_PRINTER, [TERRACE_PRINTER]), chosen(L2, [L2])),
      });
      expect(q(el, "[data-pay-equipment-heading]")!.textContent!.trim()).toBe("Reader and printer");
      expect(summary(el)).toBe("Reader 2 · receipt at Terrace");
      expect(q(el, "[data-pay-equipment-change]")!.textContent!.trim()).toBe("Change");
      const none = await mount({ equipment: equipment({}, {}) });
      expect(summary(none)).toBe("no reader · no receipt");
      const unset = await mount({ equipment: equipment({ choices: [TERRACE_PRINTER] }) });
      expect(summary(unset)).toBe("Reader 2 · no printer");
      const reading = await mount({ equipment: null });
      expect(summary(reading)).toBe("");
    });

    it("shows a practice venue's fixed reader", async () => {
      const el = await mount({
        equipment: equipment(undefined, {}),
        fixedReader: { name: "Test reader" },
      });
      expect(summary(el)).toBe("Test reader · ticket en Bar");
      el.open = true;
      await el.updateComplete;
      const reader = box(el, "cardReaderId")!;
      expect(reader.value).toBe("");
      expect(reader.shadowRoot!.querySelector(".value")?.textContent?.trim()).toBe("Test reader");
      expect(reader.disabled).toBe(true);
      expect(reader.options.map((each) => each.label)).toEqual(["Test reader"]);
    });

    it("names a practice venue's fixed reader before the equipment has been read", async () => {
      const el = await mount({
        equipment: null,
        fixedReader: { name: "Test reader" },
      });
      expect(summary(el)).toBe("Test reader");
    });
  });

  it("Cambiar asks to open the row, and never opens it itself", async () => {
    const el = await mount();
    const toggles = events<{ open: boolean }>(el, "pay-equipment-toggle");
    expect(q(el, "[data-pay-equipment-change]")!.textContent!.trim()).toBe("Cambiar");
    await userEvent.click(q(el, "[data-pay-equipment-change]")!);
    expect(toggles).toEqual([{ open: true }]);
    expect(el.open).toBe(false);
    expect(el.hasAttribute("open")).toBe(false);
  });

  describe("opened", () => {
    it("draws both drop-downs with today's labels and no Usar el predeterminado or Ninguno", async () => {
      const el = await mount({ open: true });
      expect(el.hasAttribute("open")).toBe(true);
      expect(q(el, "[data-pay-equipment-change]")).toBeNull();
      const reader = box(el, "cardReaderId")!;
      const printer = box(el, "receiptPrinterId")!;
      expect(reader.label).toBe(t("equipment.card_terminal"));
      expect(reader.search).toBe("never");
      expect(reader.placeholder).toBe("Elige el lector que tienes en la mano");
      expect(reader.value).toBe("r2");
      expect(reader.options.map((each) => each.label)).toEqual([
        "Reader 2",
        "Reader 1",
        "Reader 3, ocupado",
        "Reader 4, lo lleva Phone 2",
      ]);
      expect(printer.label).toBe(t("equipment.receipt"));
      expect(printer.search).toBe("never");
      expect(printer.placeholder).toBe("Elige una impresora");
      expect(printer.value).toBe("p1");
      expect(printer.options.map((each) => each.label)).toEqual(["Bar", "Terrace"]);
    });

    it("a printer it prints on that is no longer listed reads its plain name, then its paper", async () => {
      const back = item("p5", "Back bar", { kind: "receipt" });
      const el = await mount({
        open: true,
        equipment: equipment(byDefault(back, [BAR_PRINTER, TERRACE_PRINTER])),
      });
      const printer = box(el, "receiptPrinterId")!;
      expect(printer.value).toBe("p5");
      expect(printer.options[0]).toEqual({
        value: "p5",
        fixed: true,
        label: "Back bar",
        trailing: "papel de ticket",
      });
    });

    it("a printer another device holds reads its plain name, then its paper and busy, and still asks who has it", async () => {
      const portable = item("p3", "Portable", {
        kind: "receipt",
        portable: true,
        heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: "Marc" },
      });
      const office = item("p4", "Office", { kind: "a4" });
      const el = await mount({
        open: true,
        equipment: equipment(chosen(BAR_PRINTER, [BAR_PRINTER, portable, office])),
      });
      const printer = box(el, "receiptPrinterId")!;
      expect(printer.options).toEqual([
        { value: "p1", label: "Bar" },
        { value: "p4", label: "Office", trailing: "A4" },
        { value: "p3", label: "Portable", trailing: "papel de ticket · ocupada" },
      ]);
      const picks = events(el, "pay-equipment-pick");
      await pick(printer, "Portable");
      expect(picks).toEqual([]);
      expect(q(el, "[data-pay-take-question]")!.textContent!.trim()).toBe(
        "¿Quitar Portable a Phone 2 (Marc)?",
      );
    });

    it("lists the receipt printers with the default first, then the others by name", async () => {
      const [kitchen, zeta, beta, alley] = ["Kitchen", "Zeta", "beta", "Alley"].map((name) =>
        item(name, name),
      );
      const el = await mount({
        open: true,
        equipment: equipment(byDefault(zeta!, [kitchen!, zeta!, beta!, alley!])),
      });
      expect(await shownOptions(box(el, "receiptPrinterId")!)).toEqual([
        "Zeta",
        "Alley",
        "beta",
        "Kitchen",
      ]);
    });

    it("marks the reader required only while a card is the method", async () => {
      const el = await mount({ open: true });
      expect(box(el, "cardReaderId")!.required).toBe(false);
      el.cardRequired = true;
      await el.updateComplete;
      expect(box(el, "cardReaderId")!.required).toBe(true);
      expect(box(el, "receiptPrinterId")!.required).toBe(false);
    });

    it("greys out a busy reader so it cannot be picked", async () => {
      const el = await mount({ open: true });
      const busy = box(el, "cardReaderId")!.options.find((each) => each.value === "r3")!;
      expect(busy.disabled).toBe(true);
      const free = box(el, "cardReaderId")!.options.find((each) => each.value === "r1")!;
      expect(free.disabled).toBeFalsy();
    });

    it("leaves a field empty unless it is ready and selects the resolved reader", async () => {
      const off = item("p1", "Bar", { available: false });
      const el = await mount({
        open: true,
        equipment: equipment(chosen(off, [BAR_PRINTER, TERRACE_PRINTER]), byDefault(L1, [L1, L2])),
      });
      expect(box(el, "receiptPrinterId")!.value).toBe("");
      expect(box(el, "receiptPrinterId")!.hint).toBe("");
      expect(box(el, "cardReaderId")!.value).toBe("r1");
      expect(box(el, "cardReaderId")!.hint).toBe("");
      expect(note(el, "card_terminal")).toBeUndefined();
      expect(note(el, "receipt")).toBeUndefined();
      const none = await mount({ open: true, equipment: equipment({}, { choices: [L1] }) });
      expect(box(none, "cardReaderId")!.value).toBe("");
      expect(box(none, "receiptPrinterId")!.value).toBe("");
    });

    it("keeps showing a ready reader the list no longer offers", async () => {
      const el = await mount({ open: true, equipment: equipment(undefined, chosen(L2, [L1])) });
      expect(box(el, "cardReaderId")!.value).toBe("r2");
      expect(box(el, "cardReaderId")!.options.map((each) => each.label)).toEqual([
        "Reader 2",
        "Reader 1",
      ]);
    });

    it("picking a free reader asks for it at once", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 1");
      expect(picks).toEqual([{ role: "card_terminal", id: "r1", takeOver: false }]);
    });

    it("picking a printer asks for the receipt role", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "receiptPrinterId")!, "Terrace");
      expect(picks).toEqual([{ role: "receipt", id: "p2", takeOver: false }]);
    });

    it("picking the reader already in use asks for nothing", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 2");
      expect(picks).toEqual([]);
    });

    it("picking a reader another phone holds asks first, and takes it only on the take button", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 4");
      expect(picks).toEqual([]);
      expect(q(el, "[data-pay-take-title]")!.textContent!.trim()).toBe(
        "¿Quitárselo a otro dispositivo?",
      );
      expect(q(el, "[data-pay-take-question]")!.textContent!.trim()).toBe(
        "¿Quitar Reader 4 a Phone 2 (Marc)?",
      );
      expect(box(el, "cardReaderId")!.value).toBe("r2");
      expect(q(el, "[data-pay-take]")!.textContent!.trim()).toBe("Quitárselo");
      await userEvent.click(q(el, "[data-pay-take]")!);
      expect(picks).toEqual([{ role: "card_terminal", id: "r4", takeOver: true }]);
      expect(q(el, "[data-pay-take-title]")).toBeNull();
    });

    it("names only the device when nobody is signed in on it", async () => {
      const lone = { ...HELD, heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: null } };
      const el = await mount({
        open: true,
        equipment: equipment(undefined, chosen(L2, [L2, lone])),
      });
      await pick(box(el, "cardReaderId")!, "Reader 4");
      expect(q(el, "[data-pay-take-question]")!.textContent!.trim()).toBe(
        "¿Quitar Reader 4 a Phone 2?",
      );
    });

    it("Close in the question takes nothing", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 4");
      expect(q(el, "[data-pay-take-back]")!.textContent!.trim()).toBe("Cerrar");
      await userEvent.click(q(el, "[data-pay-take-back]")!);
      expect(picks).toEqual([]);
      expect(q(el, "[data-pay-take-title]")).toBeNull();
    });

    it("choosing a free reader after the question sends that reader and drops the question", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 4");
      expect(q(el, "[data-pay-take-question]")).not.toBeNull();
      await pick(box(el, "cardReaderId")!, "Reader 1");
      expect(picks).toEqual([{ role: "card_terminal", id: "r1", takeOver: false }]);
      expect(q(el, "[data-pay-take-question]")).toBeNull();
    });

    it("choosing the reader in use again after the question drops the question", async () => {
      const el = await mount({ open: true });
      const picks = events(el, "pay-equipment-pick");
      await pick(box(el, "cardReaderId")!, "Reader 4");
      await pick(box(el, "cardReaderId")!, "Reader 2");
      expect(picks).toEqual([]);
      expect(q(el, "[data-pay-take-question]")).toBeNull();
    });

    it("forgets an open question when the row closes", async () => {
      const el = await mount({ open: true });
      await pick(box(el, "cardReaderId")!, "Reader 4");
      el.open = false;
      await el.updateComplete;
      el.open = true;
      await el.updateComplete;
      expect(q(el, "[data-pay-take-title]")).toBeNull();
    });

    it("shows the item being saved with Guardando… under its field", async () => {
      const el = await mount({ open: true, saving: { role: "card_terminal", id: "r1" } });
      expect(box(el, "cardReaderId")!.value).toBe("r1");
      expect(box(el, "cardReaderId")!.hint).toBe("Guardando…");
      expect(note(el, "card_terminal")).toBe("Guardando…");
      expect(box(el, "receiptPrinterId")!.hint).toBe("");
      el.saving = { role: "receipt", id: "p2" };
      await el.updateComplete;
      expect(box(el, "receiptPrinterId")!.value).toBe("p2");
      expect(box(el, "receiptPrinterId")!.hint).toBe("Guardando…");
    });

    it("shows a field's refusal under that field", async () => {
      const el = await mount({
        open: true,
        fieldErrors: { card_terminal: "That reader is busy" },
      });
      expect(box(el, "cardReaderId")!.error).toBe("That reader is busy");
      expect(box(el, "cardReaderId")!.invalid).toBe(true);
      expect(box(el, "receiptPrinterId")!.error).toBe("");
      el.fieldErrors = { receipt: "No" };
      await el.updateComplete;
      expect(box(el, "receiptPrinterId")!.error).toBe("No");
    });
  });

  describe("a printer that cannot print now (default 19)", () => {
    const OFF = item("p1", "Bar", { available: false });
    const warning = (el: TillPayEquipment) =>
      q(el, "[data-pay-printer-warning]")?.textContent!.trim();

    it.each([
      ["chosen", chosen(OFF, [BAR_PRINTER, TERRACE_PRINTER])],
      ["by default", byDefault(OFF, [BAR_PRINTER, TERRACE_PRINTER])],
    ] as const)(
      "a switched-off printer %s leaves the printer field empty and warns the ticket waits for it",
      async (_how, receipt) => {
        const el = await mount({ open: true, equipment: equipment(receipt) });
        expect(box(el, "receiptPrinterId")!.value).toBe("");
        expect(box(el, "receiptPrinterId")!.invalid).toBe(false);
        expect(warning(el)).toBe(t("pay_equipment.printer_switched_off").replace("{item}", "Bar"));
        expect(q(el, "[data-pay-printer-warning]")!.getAttribute("role")).toBe("status");
      },
    );

    it("printers listed with none set warns there is no ticket printer", async () => {
      const el = await mount({
        open: true,
        equipment: equipment({ choices: [BAR_PRINTER, TERRACE_PRINTER] }),
      });
      expect(box(el, "receiptPrinterId")!.value).toBe("");
      expect(warning(el)).toBe(t("pay_equipment.printer_none"));
    });

    it("a ready printer, or a profile with no receipt printer, warns of nothing", async () => {
      const ready = await mount({ open: true });
      expect(warning(ready)).toBeUndefined();
      const fromDefault = await mount({
        open: true,
        equipment: equipment(byDefault(TERRACE_PRINTER, [BAR_PRINTER, TERRACE_PRINTER])),
      });
      expect(warning(fromDefault)).toBeUndefined();
      const none = await mount({ open: true, equipment: equipment({}) });
      expect(warning(none)).toBeUndefined();
    });

    it("the warning sits under the printer field, and shows only while the row is open", async () => {
      const el = await mount({ equipment: equipment(chosen(OFF, [BAR_PRINTER, TERRACE_PRINTER])) });
      expect(warning(el)).toBeUndefined();
      el.open = true;
      await el.updateComplete;
      const field = box(el, "receiptPrinterId")!.closest(".field")!;
      expect(field.querySelector("[data-pay-printer-warning]")).not.toBeNull();
      expect(
        box(el, "cardReaderId")!.closest(".field")!.querySelector("[data-pay-printer-warning]"),
      ).toBeNull();
    });
  });

  describe("QR and NFC", () => {
    for (const open of [false, true]) {
      it(`show only when asked for, and send their events (${open ? "opened" : "closed"})`, async () => {
        const el = await mount({ open });
        expect(q(el, "[data-pay-qr]")).toBeNull();
        expect(q(el, "[data-pay-nfc]")).toBeNull();
        el.canScan = true;
        el.askNfc = true;
        await el.updateComplete;
        expect(el.shadowRoot!.querySelectorAll("[data-pay-qr]").length).toBe(1);
        expect(el.shadowRoot!.querySelectorAll("[data-pay-nfc]").length).toBe(1);
        const qr = q(el, "[data-pay-qr]")!;
        const nfc = q(el, "[data-pay-nfc]")!;
        expect(qr.textContent!.trim()).toBe("QR");
        expect(qr.getAttribute("aria-label")).toBe(t("equipment.scan_qr"));
        expect(nfc.textContent!.trim()).toBe("NFC");
        expect(nfc.getAttribute("aria-label")).toBe(t("equipment.nfc_allow"));
        const qrs = events(el, "pay-equipment-qr");
        const nfcs = events(el, "pay-equipment-nfc");
        await userEvent.click(qr);
        await userEvent.click(nfc);
        expect(qrs).toHaveLength(1);
        expect(nfcs).toHaveLength(1);
      });
    }

    it("the events bubble out of a shadow root", async () => {
      const el = await mount({ canScan: true });
      const outer: string[] = [];
      document.body.addEventListener("pay-equipment-qr", () => outer.push("qr"), { once: true });
      await userEvent.click(q(el, "[data-pay-qr]")!);
      expect(outer).toEqual(["qr"]);
    });
  });

  it("shows why the reader went, above the row", async () => {
    const el = await mount();
    expect(q(el, "[data-pay-reader-reason]")).toBeNull();
    el.readerReason = "Phone 2 (Marc) has taken Reader 2";
    await el.updateComplete;
    expect(q(el, "[data-pay-reader-reason]")!.textContent!.trim()).toBe(
      "Phone 2 (Marc) has taken Reader 2",
    );
  });

  it("draws a hint under the reason, inside its box, only when given one", async () => {
    const el = await mount({ readerReason: "Phone 2 (Marc) has taken Reader 2" });
    expect(q(el, "[data-pay-reader-hint]")).toBeNull();
    el.readerHint = "Choose the reader you are using.";
    await el.updateComplete;
    const reason = q(el, "[data-pay-reader-reason]")!;
    expect(reason.querySelector("[data-pay-reader-line]")!.textContent!.trim()).toBe(
      "Phone 2 (Marc) has taken Reader 2",
    );
    expect(reason.querySelector("[data-pay-reader-hint]")!.textContent!.trim()).toBe(
      "Choose the reader you are using.",
    );
  });

  it("disabled disables Cambiar, QR, NFC and both drop-downs", async () => {
    const el = await mount({ canScan: true, askNfc: true, disabled: true });
    expect(disabledOf(q(el, "[data-pay-equipment-change]"))).toBe(true);
    expect(disabledOf(q(el, "[data-pay-qr]"))).toBe(true);
    expect(disabledOf(q(el, "[data-pay-nfc]"))).toBe(true);
    el.open = true;
    await el.updateComplete;
    expect(disabledOf(q(el, "[data-pay-qr]"))).toBe(true);
    expect(disabledOf(q(el, "[data-pay-nfc]"))).toBe(true);
    expect(box(el, "cardReaderId")!.disabled).toBe(true);
    expect(box(el, "receiptPrinterId")!.disabled).toBe(true);
  });

  it("keeps Cambiar, QR and NFC inside the row at 390 px with long names", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 900);
    try {
      expect(window.innerWidth).toBe(390);
      const longReader = item("r9", "Card reader on the far west terrace no 2", {
        provider: "sumup",
      });
      const longPrinter = item("p9", "Receipt printer behind the central bar 2");
      expect(longReader.name).toHaveLength(40);
      expect(longPrinter.name).toHaveLength(40);
      const el = await mount({
        canScan: true,
        askNfc: true,
        equipment: equipment(chosen(longPrinter, [longPrinter]), chosen(longReader, [longReader])),
      });
      const row = q(el, "[data-pay-equipment]")!.getBoundingClientRect();
      expect(row.right).toBeLessThanOrEqual(390);
      for (const selector of ["[data-pay-equipment-change]", "[data-pay-qr]", "[data-pay-nfc]"]) {
        const button = q(el, selector)!.getBoundingClientRect();
        expect(button.right, selector).toBeLessThanOrEqual(row.right);
        expect(button.left, selector).toBeGreaterThanOrEqual(row.left);
      }
      const text = q(el, "[data-pay-equipment-summary]")!.getBoundingClientRect();
      expect(text.right).toBeLessThanOrEqual(row.right);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

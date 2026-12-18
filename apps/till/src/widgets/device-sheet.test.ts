import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtCombobox, WtRowActions } from "@waitron/ui";
import {
  actionSheetPart,
  chooseOption,
  endSlideOf,
  frames,
  slidIn,
  SLOW_SHEET,
} from "@waitron/ui/src/test-helpers.js";
import { cameraShowing } from "@waitron/ui/test/qr-camera.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  menuOpen,
  mountWidget,
  sizeActionsAsTheTill,
  PHONE_FONT,
  shownOptions,
} from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { galicianPay } from "../i18n/strings/pay-gl.js";
import "./device-sheet.js";
import type { DeviceSheetPick, TillDeviceSheet } from "./device-sheet.js";
import type { DeviceEquipment, EquipmentItem } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import { invoicePrinterOptions } from "../state/invoice-printer-options.js";

const R2 = equipmentItem("r2", "Reader 2", { portable: true, provider: "sumup" });
const R3 = equipmentItem("r3", "Reader 3", { portable: true, provider: "sumup" });
const BUSY = equipmentItem("r4", "Reader 4", { portable: true, provider: "sumup", busy: true });
const HELD = equipmentItem("r5", "Reader 5", {
  portable: true,
  provider: "sumup",
  heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: null },
});
const BAR = equipmentItem("p1", "Bar");
const TERRACE = equipmentItem("p2", "Terrace");
const DRAWER = equipmentItem("p3", "Counter drawer");
const ALL: CapabilityFlag[] = ["print-receipt", "open-cash-drawer", "integrated-card-payment"];

function equipment(
  reader: EquipmentItem | null = R2,
  printer: EquipmentItem = BAR,
  slip: EquipmentItem = BAR,
): DeviceEquipment {
  return {
    roles: [
      roleOf("receipt", printer, [BAR, TERRACE]),
      roleOf("payment_slip", slip, [BAR, TERRACE]),
      roleOf("cash_drawer", DRAWER, [DRAWER]),
      roleOf("invoice", null, []),
      roleOf("card_terminal", reader, [R2, R3, BUSY, HELD]),
    ],
  };
}

let camera: ReturnType<typeof cameraShowing> | undefined;

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  camera?.stop();
  camera = undefined;
  vi.restoreAllMocks();
});

function film(): MediaStream {
  camera?.stop();
  camera = cameraShowing(null);
  vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
  return camera.stream;
}

async function mountSheet(props: Partial<TillDeviceSheet> = {}) {
  const { el } = await mountWidget<TillDeviceSheet>("till-device-sheet", {
    equipment: equipment(),
    capabilities: ALL,
    ...props,
  });
  const picks: DeviceSheetPick[] = [];
  el.addEventListener("device-sheet-pick", (event) =>
    picks.push((event as CustomEvent<DeviceSheetPick>).detail),
  );
  return { el, picks };
}

const sheet = (el: TillDeviceSheet) =>
  el.shadowRoot!.querySelector<WtRowActions>("wt-row-actions")!;
const popup = (el: TillDeviceSheet) =>
  sheet(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const isOpen = (el: TillDeviceSheet) => menuOpen(sheet(el));
const scanner = (el: TillDeviceSheet) => el.shadowRoot!.querySelector("till-equipment-scanner");
const rows = (el: TillDeviceSheet) =>
  [...el.shadowRoot!.querySelectorAll<WtCombobox>("wt-combobox")].map((box) => box.name);
const box = (el: TillDeviceSheet, name: string) =>
  el.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;

async function open(el: TillDeviceSheet): Promise<void> {
  el.show();
  await el.updateComplete;
  await scanner(el)?.updateComplete;
  await slidIn(actionSheetPart(sheet(el).shadowRoot!));
}

describe("till-device-sheet", () => {
  it.each([
    ["en", "Hardware", "Hardware: a printer needs attention"],
    ["es", "Hardware", es["device_sheet.label_problem"]],
    ["ca-ES", "Equipament", "Equipament: cal revisar una impressora"],
    ["ca-ES-valencia", "Equipament", "Equipament: cal revisar una impressora"],
    ["gl-ES", "Equipamento", galicianPay["device_sheet.label_problem"]],
  ] as const)(
    "names the Pay sheet and its printer warning in %s",
    async (locale, label, warning) => {
      setLocale(locale);
      const { el } = await mountSheet();
      const trigger = sheet(el).shadowRoot!.querySelector("button[part=trigger]")!;
      expect(trigger.getAttribute("aria-label")).toBe(label);
      el.badge = true;
      await el.updateComplete;
      await sheet(el).updateComplete;
      expect(trigger.getAttribute("aria-label")).toBe(warning);
      expect(trigger.getAttribute("aria-label")).toMatch(new RegExp(`^${label}:`));
      expect(sheet(el).sheetLabel).toBe(label);
    },
  );

  it("keeps its focus ring for a keyboard opener and leaves it off after a pointer click", async () => {
    const { el } = await mountSheet();
    const opener = document.createElement("button");
    opener.textContent = "Hardware";
    opener.addEventListener("click", () => el.show());
    el.parentElement!.append(opener);
    const panel = actionSheetPart(popup(el), "sheet");
    await userEvent.click(opener);
    expect(panel.matches(":focus-visible")).toBe(false);
    await userEvent.keyboard("{Escape}");
    opener.focus();
    await userEvent.keyboard("{Enter}");
    expect(panel.matches(":focus-visible")).toBe(true);
  });

  it("films only while open, and stops the camera on Done, a tap outside, Escape and removal", async () => {
    const closers: ((el: TillDeviceSheet) => void | Promise<void>)[] = [
      (el) => el.shadowRoot!.querySelector<HTMLElement>("[data-device-sheet-done]")!.click(),
      (el) => popup(el).click(),
      () => userEvent.keyboard("{Escape}"),
      (el) => el.remove(),
    ];
    for (const close of closers) {
      const stream = film();
      const { el } = await mountSheet();
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
      expect(scanner(el)).toBeNull();

      await open(el);
      await expect.poll(() => stream.getTracks()[0]!.readyState).toBe("live");
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
      await close(el);

      await expect
        .poll(() => stream.getTracks().every((track) => track.readyState === "ended"))
        .toBe(true);
      expect(isOpen(el)).toBe(false);
      vi.restoreAllMocks();
    }
  });

  it("keeps the camera's last picture, its camera stopped, until the sheet has slid away", async () => {
    const stream = film();
    const { el } = await mountSheet();
    await open(el);
    el.style.cssText = SLOW_SHEET;
    await expect.poll(() => stream.getTracks()[0]!.readyState).toBe("live");
    const camera = scanner(el)!;
    const fields = el.shadowRoot!.querySelector(".fields")!;
    // Measured from the camera's top, which moves down with the sheet.
    const place = () => {
      const { top, height } = camera.getBoundingClientRect();
      return [height, fields.getBoundingClientRect().top - top].map(Math.round);
    };
    const before = place();
    expect(before[0]).toBeGreaterThan(0);

    el.shadowRoot!.querySelector<HTMLElement>("[data-device-sheet-done]")!.click();
    await el.updateComplete;
    await frames(2);

    expect(isOpen(el)).toBe(false);
    expect(stream.getTracks().every((track) => track.readyState === "ended")).toBe(true);
    expect(scanner(el)).toBe(camera);
    expect(camera.shadowRoot!.querySelector("video")!.paused).toBe(true);
    expect(place()).toEqual(before);
    await endSlideOf(el);
    expect(scanner(el)).toBeNull();
  });

  it("films again when closed and opened again before it redraws", async () => {
    const first = film();
    const { el } = await mountSheet();
    await open(el);
    await expect.poll(() => first.getTracks()[0]!.readyState).toBe("live");
    const second = film();

    el.hide();
    el.show();
    await el.updateComplete;

    expect(isOpen(el)).toBe(true);
    expect(first.getTracks().every((track) => track.readyState === "ended")).toBe(true);
    const video = () => scanner(el)?.shadowRoot!.querySelector("video");
    await expect.poll(() => video()?.srcObject).toBe(second);
    expect(second.getTracks()[0]!.readyState).toBe("live");
    expect(video()!.paused).toBe(false);
  });

  it("lists a printer role's default first, then the others by name", async () => {
    setLocale("es");
    const [kitchen, zeta, beta, alley] = ["Kitchen", "Zeta", "beta", "Alley"].map((name) =>
      equipmentItem(name, name),
    );
    const slip = {
      ...roleOf("payment_slip", null, [kitchen!, zeta!, beta!, alley!]),
      default: zeta!,
    };
    const base = equipment();
    const { el } = await mountSheet({
      equipment: {
        roles: base.roles.map((role) => (role.role === "payment_slip" ? slip : role)),
      },
    });
    await open(el);
    expect(await shownOptions(box(el, "paymentSlipPrinterId"))).toEqual([
      "Zeta",
      "Alley",
      "beta",
      "Kitchen",
    ]);
  });

  it("draws each printer by its plain name, its paper and busy after it, and a stored choice off the list by name only", async () => {
    const carried = equipmentItem("p4", "Carried", {
      kind: "receipt",
      portable: true,
      heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: null },
    });
    const office = equipmentItem("p5", "Office", { kind: "a4" });
    const gone = equipmentItem("p6", "Gone");
    const base = equipment();
    const { el } = await mountSheet({
      equipment: {
        roles: base.roles.map((role) =>
          role.role === "receipt"
            ? roleOf("receipt", BAR, [BAR, carried, office])
            : role.role === "payment_slip"
              ? roleOf("payment_slip", gone, [carried])
              : role,
        ),
      },
    });
    await open(el);
    expect(box(el, "receiptPrinterId").options).toEqual([
      { value: "p1", label: "Bar" },
      { value: "p4", label: "Carried", trailing: "receipt paper · busy" },
      { value: "p5", label: "Office", trailing: "A4" },
    ]);
    expect(box(el, "paymentSlipPrinterId").options).toEqual([
      { value: "p6", fixed: true, label: "Gone" },
      { value: "p4", label: "Carried", trailing: "receipt paper · busy" },
    ]);
  });

  it("draws a saved switched-off printer that is no longer listed with its paper and state", async () => {
    const backBar = equipmentItem("p7", "Back bar", { kind: "receipt", available: false });
    const base = equipment();
    const { el } = await mountSheet({
      equipment: {
        roles: base.roles.map((role) =>
          role.role === "payment_slip" ? roleOf("payment_slip", backBar, [BAR, TERRACE]) : role,
        ),
      },
    });
    await open(el);
    const slip = box(el, "paymentSlipPrinterId");
    expect(slip.value).toBe("p7");
    expect(slip.options[0]).toEqual({
      value: "p7",
      fixed: true,
      label: "Back bar",
      trailing: "receipt paper · switched off",
    });
  });

  it("keeps the upright camera gap and lets Done scroll into the sideways panel", async () => {
    film();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    try {
      for (const [width, height] of [
        [390, 844],
        [844, 390],
      ] as const) {
        await page.viewport(width, height);
        const { el } = await mountSheet();
        await open(el);
        const panel = actionSheetPart(sheet(el).shadowRoot!, "sheet");
        const done = el.shadowRoot!.querySelector("[data-device-sheet-done]")!;
        sizeActionsAsTheTill(el);

        for (const name of rows(el)) {
          const value = box(el, name).shadowRoot!.querySelector('[part="value"]')!;
          expect(getComputedStyle(value).fontSize, name).toBe("16px");
          el.style.setProperty("--wt-font-size-till-action", "17px");
          expect(getComputedStyle(value).fontSize, name).toBe("17px");
          el.style.removeProperty("--wt-font-size-till-action");
        }
        expect(getComputedStyle(done.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
        if (height > width) {
          const top = panel.getBoundingClientRect().top;
          expect(top).toBe(56 + 12);
          const grip = actionSheetPart(sheet(el).shadowRoot!, "handle").getBoundingClientRect();
          expect(scanner(el)!.getBoundingClientRect().top - grip.bottom).toBe(8);
          expect(height - done.getBoundingClientRect().bottom).toBe(24);
        } else {
          expect(panel.getBoundingClientRect().bottom).toBeLessThan(height);
          done.scrollIntoView({ block: "end" });
          await expect
            .poll(() => done.getBoundingClientRect().bottom)
            .toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
        }
        cleanupWidgets();
      }
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([
    [390, 0],
    [1180, 760],
    [1920, 1200],
  ] as const)("fits Hardware with a gap under its contents at %i px", async (width, inset) => {
    const viewport = { width: innerWidth, height: innerHeight };
    try {
      await page.viewport(width, 820);
      const { el } = await mountSheet({ panelInset: inset });
      await open(el);
      const panel = actionSheetPart(sheet(el).shadowRoot!, "sheet");
      const content = el.shadowRoot!.querySelector(".content")!;
      const { left, right, bottom } = panel.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(inset);
      expect(right).toBeLessThanOrEqual(width);
      if (width === 390) expect([left, right]).toEqual([0, 390]);
      const line = parseFloat(getComputedStyle(panel).borderBottomWidth);
      expect(line).toBe(inset === 0 ? 0 : 1);
      expect(bottom - line - content.getBoundingClientRect().bottom).toBe(12);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("announces opening and closing as its own event, keeping the inner menu's inside", async () => {
    const { el } = await mountSheet();
    const heard: string[] = [];
    for (const type of ["device-sheet-toggle", "wt-row-actions-toggle"])
      el.addEventListener(type, (event) =>
        heard.push(`${type} ${(event as CustomEvent<{ open: boolean }>).detail.open}`),
      );

    await open(el);
    el.hide();
    await expect
      .poll(() => heard)
      .toEqual(["device-sheet-toggle true", "device-sheet-toggle false"]);
  });

  it("draws no camera box without camera access, only the unavailable line", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    try {
      const { el } = await mountSheet();
      await open(el);

      const root = scanner(el)!.shadowRoot!;
      expect(root.querySelector("[data-scanner-camera]")).toBeNull();
      expect(el.shadowRoot!.querySelector(".done .form-message")?.textContent).toContain(
        t("equipment.camera_unavailable"),
      );
    } finally {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
  });

  it("without a camera, keeps the NFC hint inset and the camera refusal above Done", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    try {
      const { el } = await mountSheet({ nfcPermission: "granted" });
      await open(el);
      const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-device-sheet-hint]")!;
      await expect.poll(() => hint.textContent!.trim()).toBe(t("device_sheet.hint_nfc"));

      const line = el.shadowRoot!.querySelector<HTMLElement>(".done .form-message")!;
      const content = el.shadowRoot!.querySelector(".content")!.getBoundingClientRect();
      const inset = (each: HTMLElement) =>
        each.getBoundingClientRect().left + parseFloat(getComputedStyle(each).paddingLeft);
      expect(scanner(el)!.getBoundingClientRect().height).toBe(0);
      expect(inset(hint) - content.left).toBe(20);
      expect(
        el.shadowRoot!.querySelector("[data-device-sheet-done]")!.getBoundingClientRect().top -
          line.getBoundingClientRect().bottom,
      ).toBe(12);

      el.nfcPermission = null;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-device-sheet-hint]")).toBeNull();
    } finally {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
  });

  it("offers the list again once a camera that was refused is back, on the next opening", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    const { el } = await mountSheet();
    try {
      await open(el);
      await expect.poll(() => el.shadowRoot!.querySelector("[data-device-sheet-hint]")).toBeNull();
      el.hide();
      await expect.poll(() => scanner(el)).toBeNull();
    } finally {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
    film();
    await open(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-device-sheet-hint]")?.textContent?.trim())
      .toBe(t("device_sheet.hint"));
  });

  it("puts the caption on one line at 390 px, in English and Spanish", async () => {
    film();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const face = await loadPhoneFont();
    try {
      expect(face.status).toBe("loaded");
      expect(document.fonts.has(face)).toBe(true);
      await page.viewport(390, 844);
      for (const [locale, words] of [
        ["en", "Scan the QR sticker on the hardware · repeat as needed"],
        ["es", es["device_sheet.caption"]],
      ] as const) {
        setLocale(locale);
        const { el } = await mountSheet();
        const host = el.parentElement!;
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        host.style.fontFamily = "var(--wt-font-family)";
        await open(el);
        const caption =
          scanner(el)!.shadowRoot!.querySelector<HTMLElement>("[data-scanner-caption]")!;
        expect(getComputedStyle(caption).fontFamily, locale).toBe(PHONE_FONT);
        const range = document.createRange();
        range.selectNodeContents(caption);
        const lines = new Set([...range.getClientRects()].map((each) => Math.round(each.top)));
        expect(lines.size, locale).toBe(1);
        expect(caption.textContent, locale).not.toContain("'");
        expect(caption.textContent?.trim(), locale).toBe(words);
        expect(caption.textContent, locale).toContain("hardware");
        cleanupWidgets();
      }
    } finally {
      document.fonts.delete(face);
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("draws the hint's lines at the frame's spacing, about 1.4 times the text", async () => {
    const { el } = await mountSheet();
    const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-device-sheet-hint]")!;
    const style = getComputedStyle(hint);
    const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    expect(ratio).toBeGreaterThanOrEqual(1.35);
    expect(ratio).toBeLessThanOrEqual(1.5);
  });

  it("asks for a reader in general words, so a lost reader's line is not said twice", async () => {
    const { el } = await mountSheet({
      equipment: equipment(null),
      readerReason: "Reader 2 was taken by Phone 2 (Marc)",
      readerHint: t("pay_equipment.choose_reader_in_use"),
    });
    const placeholder = box(el, "cardReaderId").placeholder;
    expect(placeholder).toBe(t("device_sheet.reader_placeholder"));
    expect(el.shadowRoot!.querySelector("[data-pay-reader-hint]")!.textContent!.trim()).toBe(
      t("pay_equipment.choose_reader_in_use"),
    );
    expect(placeholder.replace(/\.$/, "")).not.toBe(
      t("pay_equipment.choose_reader_in_use").replace(/\.$/, ""),
    );
  });

  it("lists card reader, receipt, slip and drawer in that order, each by its flag", async () => {
    const all = await mountSheet();
    expect(rows(all.el)).toEqual([
      "cardReaderId",
      "receiptPrinterId",
      "paymentSlipPrinterId",
      "cashDrawerPrinterId",
    ]);
    const noDrawer = await mountSheet({
      capabilities: ["print-receipt", "integrated-card-payment"],
    });
    expect(rows(noDrawer.el)).toEqual(["cardReaderId", "receiptPrinterId", "paymentSlipPrinterId"]);
    const noReceipt = await mountSheet({
      capabilities: ["open-cash-drawer", "integrated-card-payment"],
    });
    expect(rows(noReceipt.el)).toEqual(["cardReaderId", "cashDrawerPrinterId"]);
    const noCard = await mountSheet({ capabilities: ["print-receipt", "open-cash-drawer"] });
    expect(rows(noCard.el)).toEqual([
      "receiptPrinterId",
      "paymentSlipPrinterId",
      "cashDrawerPrinterId",
    ]);
  });

  it("draws a practice payment's fixed reader with no reader listed", async () => {
    const { el } = await mountSheet({
      equipment: { roles: [roleOf("card_terminal", null, [])] },
      fixedReader: { name: "Simulator" },
    });
    expect(box(el, "cardReaderId").options.map((option) => option.label)).toEqual(["Simulator"]);
    expect(box(el, "cardReaderId").disabled).toBe(true);
  });

  it("draws a chevron on every dropdown, even with one choice, and the device icon on its button", async () => {
    const { el } = await mountSheet();
    const drawn = (icon: Element | null | undefined) =>
      icon?.shadowRoot?.querySelector("path")?.getAttribute("d") ?? "";
    for (const name of rows(el)) {
      await box(el, name).updateComplete;
      expect(drawn(box(el, name).shadowRoot!.querySelector(".chevron")), name).not.toBe("");
    }
    const trigger = sheet(el).shadowRoot!.querySelector('[part="trigger"] wt-icon');
    expect(drawn(trigger)).not.toBe("");
  });

  it("highlights every role a scan changed: a printer sticker picks up receipt and slip together", async () => {
    film();
    const { el, picks } = await mountSheet();
    await open(el);

    scanner(el)!.dispatchEvent(
      new CustomEvent("equipment-scanned", {
        detail: { kind: "printer", id: "p2" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(picks).toEqual([{ kind: "printer", id: "p2", via: "scan" }]);
    el.equipment = equipment(R2, TERRACE, TERRACE);
    el.notice = { message: "Picked up Terrace", tone: "info" };
    await el.updateComplete;

    const lit = (name: string) => box(el, name).highlight;
    expect([lit("cardReaderId"), lit("receiptPrinterId"), lit("paymentSlipPrinterId")]).toEqual([
      false,
      true,
      true,
    ]);
    expect(isOpen(el)).toBe(true);
    expect(scanner(el)).not.toBeNull();
  });

  it("highlights what each answer changed when two scans were sent before the first answer", async () => {
    film();
    const { el } = await mountSheet();
    await open(el);
    for (const detail of [
      { kind: "reader", id: "r3" },
      { kind: "printer", id: "p2" },
    ])
      scanner(el)!.dispatchEvent(new CustomEvent("equipment-scanned", { detail, bubbles: true }));
    const lit = () => rows(el).filter((name) => box(el, name).highlight);

    el.equipment = equipment(R3);
    el.notice = { message: "Picked up Reader 3", tone: "info" };
    await el.updateComplete;
    expect(lit()).toEqual(["cardReaderId"]);
    el.equipment = equipment(R3, TERRACE, TERRACE);
    el.notice = { message: "Picked up Terrace", tone: "info" };
    await el.updateComplete;
    expect(lit()).toEqual(["receiptPrinterId", "paymentSlipPrinterId"]);
  });

  it("sends a free pick at once, asks Take it? for a held one, and offers a busy reader unpickable", async () => {
    const { el, picks } = await mountSheet();
    await open(el);
    const reader = box(el, "cardReaderId");
    expect(reader.options.find((option) => option.value === "r4")?.disabled).toBe(true);

    await chooseOption(reader, "r3");
    await chooseOption(reader, "r5");
    await el.updateComplete;
    expect(picks).toEqual([{ role: "card_terminal", id: "r3", takeOver: false, via: "list" }]);
    const confirm = el.shadowRoot!.querySelector<HTMLElement>("[data-equipment-confirm]")!;
    expect(confirm.closest("[data-keep-open]")).not.toBeNull();
    confirm.querySelector<HTMLElement>("[data-equipment-take]")!.click();
    await el.updateComplete;

    expect(picks.at(-1)).toEqual({ role: "card_terminal", id: "r5", takeOver: true, via: "list" });
    expect(el.shadowRoot!.querySelector("[data-equipment-confirm]")).toBeNull();
    expect(isOpen(el)).toBe(true);
  });

  it("is inert while disabled, and turning disabled on closes an open sheet", async () => {
    film();
    const { el } = await mountSheet();
    await open(el);

    el.disabled = true;
    await el.updateComplete;
    await expect.poll(() => isOpen(el)).toBe(false);
    expect(scanner(el)).toBeNull();
    expect(sheet(el).disabled).toBe(true);
    el.show();
    await el.updateComplete;
    expect(isOpen(el)).toBe(false);
    expect(box(el, "cardReaderId").disabled).toBe(true);
  });

  it("shows a reader refusal under Card reader, and a printer problem on the button", async () => {
    const { el } = await mountSheet({ errors: { card_terminal: "Take it first" }, badge: true });

    expect(box(el, "cardReaderId").error).toBe("Take it first");
    expect(box(el, "receiptPrinterId").error).toBe("");
    expect(sheet(el).querySelector('[slot="badge"]')).not.toBeNull();
  });

  it("keeps a reader refusal on screen when the reader list comes back empty", async () => {
    const { el } = await mountSheet({ errors: { card_terminal: "Take it first" } });
    el.equipment = { roles: [roleOf("card_terminal", null, [])] };
    await el.updateComplete;
    expect(box(el, "cardReaderId")?.error).toBe("Take it first");
  });

  it("draws the reader's problem only on a profile that takes cards on a reader", async () => {
    const reason = { readerReason: "Reader 2 is switched off" };
    const withCard = await mountSheet(reason);
    const cashOnly = await mountSheet({ ...reason, capabilities: ["print-receipt"] });

    expect(withCard.el.shadowRoot!.querySelector("[data-pay-reader-reason]")).not.toBeNull();
    expect(cashOnly.el.shadowRoot!.querySelector("[data-pay-reader-reason]")).toBeNull();
  });

  it("adds the NFC sentence where the browser supports NFC, and drops it once NFC proved unavailable", async () => {
    const hint = (el: TillDeviceSheet) =>
      el.shadowRoot!.querySelector("[data-device-sheet-hint]")!.textContent!.trim();
    const { el } = await mountSheet();
    expect(hint(el)).toBe(t("device_sheet.hint"));

    el.nfcPermission = "granted";
    await el.updateComplete;
    expect(hint(el)).toBe(`${t("device_sheet.hint")} ${t("device_sheet.hint_nfc")}`);

    el.nfcUnavailable = true;
    await el.updateComplete;
    expect(hint(el)).toBe(t("device_sheet.hint"));

    el.notice = { message: "Picked up Reader 3", tone: "info" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-device-sheet-hint]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-notice]")!.textContent).toContain(
      "Picked up Reader 3",
    );
  });

  it("keeps Allow NFC while permission is prompt, after a sticker's notice too", async () => {
    const { el } = await mountSheet({ nfcPermission: "prompt" });
    el.notice = { message: "Picked up Reader 3", tone: "info" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pay-nfc]")).not.toBeNull();
  });
});

describe("till-device-sheet: the Invoice printer row", () => {
  const OPTIONS: InvoiceDeliveryOptions = {
    printers: [
      { id: "pp-office", name: "Office", kind: "a4", own: "invoice" },
      { id: "pp-back", name: "Back office", kind: "a4", own: null },
      { id: "p1", name: "Bar", kind: "receipt", own: "receipt" },
      { id: "p2", name: "Terrace", kind: "receipt", own: null },
    ],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  };
  const listed = (name: string) => ({ name, options: invoicePrinterOptions(OPTIONS) });

  async function mountInvoice(props: Partial<TillDeviceSheet> = {}) {
    const mounted = await mountSheet({ invoicePrinter: listed("Office"), ...props });
    const invoicePicks: { value: string }[] = [];
    mounted.el.addEventListener("device-sheet-invoice-pick", (event) =>
      invoicePicks.push((event as CustomEvent<{ value: string }>).detail),
    );
    return { ...mounted, invoicePicks };
  }

  it("takes Receipt printer's place, closed on the printer Pay's line names, listing the full invoice screen's Printer rows", async () => {
    const { el } = await mountInvoice();
    expect(rows(el)).toEqual([
      "cardReaderId",
      "invoicePrinterId",
      "paymentSlipPrinterId",
      "cashDrawerPrinterId",
    ]);
    const row = box(el, "invoicePrinterId");
    expect(row.label).toBe(t("equipment.invoice"));
    expect(row.options).toEqual(invoicePrinterOptions(OPTIONS));
    expect(row.value).toBe("a4");
    el.invoicePrinter = null;
    await el.updateComplete;
    expect(rows(el)).toContain("receiptPrinterId");
    expect(rows(el)).not.toContain("invoicePrinterId");
  });

  it("shows the named printer alone while the rows are unread", async () => {
    const { el } = await mountInvoice({ invoicePrinter: { name: "Office", options: [] } });
    const row = box(el, "invoicePrinterId");
    expect(row.options.map((option) => option.label)).toEqual(["Office"]);
    expect(row.options.find((option) => option.value === row.value)?.label).toBe("Office");
  });

  it("closes on the row its id names, not the first row with its name, and on the name alone when no row is that printer", async () => {
    const twins = invoicePrinterOptions({
      ...OPTIONS,
      printers: OPTIONS.printers.map((printer) =>
        printer.id === "pp-back" ? { ...printer, name: "Office" } : printer,
      ),
    });
    const { el } = await mountInvoice({
      invoicePrinter: { name: "Office", row: "pp-back", options: twins },
    });
    expect(box(el, "invoicePrinterId").value).toBe("pp-back");
    el.invoicePrinter = { name: "Office", row: null, options: twins };
    await el.updateComplete;
    const row = box(el, "invoicePrinterId");
    expect(row.options).toHaveLength(twins.length + 1);
    expect(twins.some((option) => option.value === row.value)).toBe(false);
  });

  it("raises its own event for a pick, never a device pick, and shows the pick while it saves", async () => {
    const { el, picks, invoicePicks } = await mountInvoice();
    await open(el);
    await chooseOption(box(el, "invoicePrinterId"), "p2");
    expect(invoicePicks).toEqual([{ value: "p2" }]);
    expect(picks).toEqual([]);
    el.saving = { role: "invoice", id: "p2" };
    await el.updateComplete;
    expect(box(el, "invoicePrinterId").value).toBe("p2");
    expect(el.shadowRoot!.querySelector("[data-pay-note=invoice]")).not.toBeNull();
  });

  it("shows its refusal under it, and the switched-off warning only when it names the receipt printer", async () => {
    const off = equipmentItem("p1", "Bar", { available: false });
    const switchedOff = { ...equipment(), roles: [roleOf("receipt", off, [off])] };
    const { el } = await mountInvoice({ equipment: switchedOff, errors: { invoice: "Gone" } });
    expect(box(el, "invoicePrinterId").error).toBe("Gone");
    const warning = () => el.shadowRoot!.querySelector("[data-pay-printer-warning]");
    expect(warning()).toBeNull();
    el.invoicePrinter = listed("Bar");
    await el.updateComplete;
    expect(warning()).not.toBeNull();
  });

  async function openInvoiceList(el: TillDeviceSheet) {
    const field = box(el, "invoicePrinterId");
    const trigger = field.shadowRoot!.querySelector<HTMLElement>(".trigger")!;
    await userEvent.click(trigger);
    await field.updateComplete;
    await new Promise(requestAnimationFrame);
    return { field, trigger };
  }

  it("lists its own printers first, then the others by name, as the full invoice screen's Printer field does", async () => {
    const options: InvoiceDeliveryOptions = {
      ...OPTIONS,
      printers: [
        { id: "pp-stock", name: "Stockroom", kind: "a4", own: null },
        { id: "pp-back", name: "Back office", kind: "a4", own: null },
        { id: "pp-office", name: "Office", kind: "a4", own: "invoice" },
        { id: "p3", name: "Window", kind: "receipt", own: null },
        { id: "p1", name: "Bar", kind: "receipt", own: null },
        { id: "p2", name: "Terrace", kind: "receipt", own: "receipt" },
      ],
    };
    const { el } = await mountInvoice({
      invoicePrinter: { name: "Office", options: invoicePrinterOptions(options) },
    });
    await open(el);
    const { field } = await openInvoiceList(el);
    const drawn = [...field.shadowRoot!.querySelectorAll('[role="group"]')].map((group) => [
      group.querySelector(".group-heading")!.textContent!.trim(),
      ...[...group.querySelectorAll('[role="option"] .option-label')].map((row) =>
        row.textContent!.trim(),
      ),
    ]);
    expect(drawn).toEqual([
      [t("invoice.printers_a4"), "Office", "Back office", "Stockroom"],
      [t("invoice.printers_receipt"), "Terrace", "Bar", "Window"],
    ]);
  });

  it.each([
    [390, 844, "below"],
    [1024, 768, "above"],
  ] as const)(
    "at %ipx by %ipx opens its list whole, %s the field and above Done, leaving the camera and rows where they were",
    async (width, height, side) => {
      film();
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, height);
        const { el } = await mountInvoice({
          invoicePrinter: { name: "Office", options: invoicePrinterOptions(OPTIONS) },
        });
        await open(el);
        const scroller = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        const slip = el.shadowRoot!.querySelector("[data-device-sheet-row=payment_slip]")!;
        const cameraTop = scanner(el)!.getBoundingClientRect().top;
        const slipTop = slip.getBoundingClientRect().top;
        const { field, trigger } = await openInvoiceList(el);
        const list = field.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
        const rows = field.shadowRoot!.querySelector<HTMLElement>(".list")!;
        const done = el.shadowRoot!.querySelector("[data-device-sheet-done]")!;
        expect(scroller.scrollTop).toBe(0);
        expect(scanner(el)!.getBoundingClientRect().top).toBeCloseTo(cameraTop, 0);
        expect(slip.getBoundingClientRect().top).toBeCloseTo(slipTop, 0);
        const anchor = trigger.getBoundingClientRect();
        if (side === "below") expect(list.top).toBeCloseTo(anchor.bottom, 0);
        else expect(list.bottom).toBeCloseTo(anchor.top, 0);
        expect(list.top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
        expect(list.bottom).toBeLessThanOrEqual(done.getBoundingClientRect().top);
        expect(rows.scrollHeight - rows.clientHeight).toBeLessThanOrEqual(1);
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it("on a phone held sideways shows at least three rows of its list, cutting the next part-way, inside the sheet's scrolling part and with no room added, Done in view below it", async () => {
    film();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(844, 390);
      const { el } = await mountInvoice({
        capabilities: ["print-receipt", "integrated-card-payment"],
      });
      await open(el);
      const scroller = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
      const contentHeight = scroller.scrollHeight;
      // Scrolled to the end, as a person scrolls to reach the field: 95 px above it, 56 below.
      scroller.scrollTop = contentHeight;
      const { field } = await openInvoiceList(el);
      const list = field.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
      const listbox = field.shadowRoot!.querySelector<HTMLElement>(".list")!;
      const shown = listbox.getBoundingClientRect();
      const rows = [...listbox.querySelectorAll(".group-heading, [role=option]")].map((row) =>
        row.getBoundingClientRect(),
      );
      const done = el
        .shadowRoot!.querySelector("[data-device-sheet-done]")!
        .getBoundingClientRect();
      expect(
        rows.filter((row) => row.top >= shown.top - 0.5 && row.bottom <= shown.bottom + 0.5).length,
      ).toBeGreaterThanOrEqual(3);
      const quarter = (row: DOMRect) => row.height / 4 - 0.5;
      expect(
        rows.some(
          (row) =>
            shown.bottom - row.top >= quarter(row) && row.bottom - shown.bottom >= quarter(row),
        ),
      ).toBe(true);
      expect(scroller.scrollHeight).toBe(contentHeight);
      expect(getComputedStyle(field).marginBottom).toBe("0px");
      expect(list.top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
      expect(list.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
      expect(done.bottom).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([
    ["invoice", "invoicePrinterId"],
    ["receipt", "receiptPrinterId"],
  ] as const)(
    "starts the %s row's refusal under its label, not at the box's edge",
    async (role, name) => {
      const words = "This device can no longer print invoices on that printer.";
      const { el } = await mountInvoice({
        ...(role === "receipt" ? { invoicePrinter: null } : {}),
        errors: { [role]: words },
      });
      await open(el);
      const field = box(el, name);
      const start = (node: Element) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects()[0]!.left;
      };
      const label = start(field.shadowRoot!.querySelector(".field-label")!);
      const refusal = field.shadowRoot!.querySelector("[data-error]")!;
      expect(refusal.textContent).toBe(words);
      expect(Math.abs(start(refusal) - label)).toBeLessThanOrEqual(1);
      const fieldBox = field.shadowRoot!.querySelector(".field")!.getBoundingClientRect();
      expect(refusal.getBoundingClientRect().right).toBeLessThanOrEqual(fieldBox.right);
    },
  );

  it("starts its Saving… note where its refusal starts, under the label", async () => {
    const { el } = await mountInvoice({ saving: { role: "invoice", id: "pp-back" } });
    await open(el);
    const field = box(el, "invoicePrinterId");
    const start = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects()[0]!.left;
    };
    const label = start(field.shadowRoot!.querySelector(".field-label")!);
    const note = el.shadowRoot!.querySelector("[data-pay-note=invoice]")!;
    expect(note.textContent).toBe(t("pay_equipment.saving"));
    expect(Math.abs(start(note) - label)).toBeLessThanOrEqual(1);
  });
});

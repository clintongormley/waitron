import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtCombobox } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cameraShowing } from "@waitron/ui/test/qr-camera.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./device-sheet.js";
import type { TillDeviceSheet } from "./device-sheet.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { invoicePrinterOptions } from "../state/invoice-printer-options.js";

const R2 = equipmentItem("r2", "Reader 2", { portable: true, provider: "sumup" });
const R3 = equipmentItem("r3", "Reader 3", {
  portable: true,
  provider: "sumup",
  heldBy: { deviceId: "d2", deviceName: "Phone 2", personName: "Marc" },
});
const R4 = equipmentItem("r4", "Reader 4", { portable: true, provider: "sumup" });
const BAR = equipmentItem("p1", "Bar");
const OFF = equipmentItem("p2", "Terrace", { available: false });
const DRAWER = equipmentItem("p3", "Counter drawer");

const equipmentWith = (reader = R2, receipt = BAR): DeviceEquipment => ({
  roles: [
    roleOf("receipt", receipt, [BAR]),
    roleOf("payment_slip", BAR, [BAR]),
    roleOf("cash_drawer", DRAWER, [DRAWER]),
    roleOf("invoice", null, []),
    roleOf("card_terminal", reader, [R2, R3, R4]),
  ],
});
const equipment = equipmentWith();

const CARD_AND_RECEIPT: CapabilityFlag[] = ["print-receipt", "integrated-card-payment"];

let camera: ReturnType<typeof cameraShowing> | undefined;
const [width, height] = [innerWidth, innerHeight];

beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  camera?.stop();
  camera = undefined;
  vi.restoreAllMocks();
  await page.viewport(width, height);
});

async function opened(theme: Theme, props: Partial<TillDeviceSheet> = {}) {
  const mounted = await mountWidget<TillDeviceSheet>(
    "till-device-sheet",
    { equipment, capabilities: CARD_AND_RECEIPT, nfcPermission: "prompt", ...props },
    theme,
  );
  mounted.el.show();
  await mounted.el.updateComplete;
  return mounted;
}

describe.each(["light", "dark"] as const)("till-device-sheet a11y (%s theme)", (theme) => {
  it("r 1, filming, has no violations", async () => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const { el, host } = await opened(theme);
    const video = () => el.shadowRoot!.querySelector("till-equipment-scanner")!.shadowRoot!;
    await expect.poll(() => video().querySelector("video")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("r 2, after a scan, with the drawer and a printer problem, has no violations", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const { el, host } = await opened(theme, {
      equipment: equipmentWith(R2, OFF),
      capabilities: [...CARD_AND_RECEIPT, "open-cash-drawer"],
      badge: true,
    });
    el.equipment = equipmentWith(R4, OFF);
    el.notice = { message: "Picked up Reader 4", tone: "info" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtCombobox>('[name="cardReaderId"]')!.highlight).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-pay-printer-warning]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a practice payment's fixed reader has no violations", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const { el, host } = await opened(theme, { fixedReader: { name: "Simulator" } });
    expect(el.shadowRoot!.querySelector<WtCombobox>('[name="cardReaderId"]')!.disabled).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("an error notice, a lost reader and a refusal under Card reader have no violations", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const { el, host } = await opened(theme, {
      notice: { message: "That sticker is not on this device's list", tone: "refusal" },
      readerReason: "Phone 2 (Marc) took Reader 2",
      readerHint: "Choose the reader you are using.",
      errors: { card_terminal: "That reader is busy" },
      saving: { role: "receipt", id: "p1" },
    });
    expect(
      el.shadowRoot!.querySelector(".done .form-message + [data-device-sheet-done]"),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
    await page.viewport(1024, 768);
    const fields = el.shadowRoot!.querySelector(".fields")!;
    const line = el.shadowRoot!.querySelector(".done .form-message")!;
    await expect
      .poll(() => line.getBoundingClientRect().top - fields.getBoundingClientRect().bottom)
      .toBe(16);
  });

  it("r 3, the Invoice printer row open with a refusal under it, has no violations", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const options = invoicePrinterOptions({
      printers: [
        { id: "pp-office", name: "Office", kind: "a4", own: "invoice" },
        { id: "p1", name: "Bar", kind: "receipt", own: "receipt" },
      ],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
    const { el, host } = await opened(theme, {
      invoicePrinter: { name: "Office", options },
      errors: { invoice: "That printer is no longer on the list." },
    });
    const row = el.shadowRoot!.querySelector<WtCombobox>('[name="invoicePrinterId"]')!;
    row.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await row.updateComplete;
    expect(row.shadowRoot!.querySelectorAll("[role=option]").length).toBe(2);
    await expectNoA11yViolations(host);
  });

  it("Take it? has no violations", async () => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const { el, host } = await opened(theme);
    await chooseOption(el.shadowRoot!.querySelector<WtCombobox>('[name="cardReaderId"]')!, "r3");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-equipment-confirm]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("with no camera, and the trigger closed and disabled, has no violations", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    try {
      const { el, host } = await opened(theme);
      await expectNoA11yViolations(host);
      el.disabled = true;
      await el.updateComplete;
      await expectNoA11yViolations(host);
    } finally {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
  });
});

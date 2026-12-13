import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { qrSvg } from "@waitron/shared/src/qr.js";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import type { WtDialog } from "@waitron/ui";
import { TillCloudEmergencyDialog } from "./cloud-emergency-dialog.js";

let locale = currentLocale();
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
const entrance = { address: "https://emergency.example.test/" };

function shown(el: TillCloudEmergencyDialog) {
  const frame = el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  const lines = [...el.shadowRoot!.querySelectorAll("p")].map((p) => p.textContent!.trim());
  const buttons = [...el.shadowRoot!.querySelectorAll("wt-button")].map((b) =>
    b.textContent!.trim(),
  );
  return { frame, lines, buttons };
}

it("the till's card shows the heading, the QR code, the link and one line", async () => {
  const { el } = await mountWidget<TillCloudEmergencyDialog>("till-cloud-emergency-dialog", {
    entrance,
  });
  const { frame, lines, buttons } = shown(el);
  expect(frame.heading).toBe("Start the venue in the cloud");
  const expectedQr = new DOMParser().parseFromString(qrSvg(entrance.address), "image/svg+xml");
  expect(
    el
      .shadowRoot!.querySelector("[data-emergency-qr] svg")
      ?.isEqualNode(expectedQr.documentElement),
  ).toBe(true);
  expect(lines).toEqual(["You will need a copy of the current master key."]);
  expect(buttons).toEqual(["Close", "Open here"]);
  expect(el.shadowRoot!.textContent).not.toContain(entrance.address);
  await frame.updateComplete;
  const native = frame.shadowRoot!.querySelector("dialog")!;
  await vi.waitFor(() => expect(native.open).toBe(true));
  expect(native.matches(":focus-within")).toBe(true);
});

it("shows the card in Spanish and sends Open here to its owner", async () => {
  setLocale("es");
  const { el, host } = await mountWidget<TillCloudEmergencyDialog>("till-cloud-emergency-dialog", {
    entrance,
  });
  const { frame, lines, buttons } = shown(el);
  expect(frame.heading).toBe(es["cloud_emergency.start"]);
  expect(lines).toEqual([es["cloud_emergency.master_key"]]);
  expect(buttons).toEqual([es["cloud_emergency.close"], es["cloud_emergency.open"]]);
  const opened = vi.fn();
  host.addEventListener("open-cloud-emergency", opened);
  el.shadowRoot!.querySelector<HTMLElement>("[data-open-here]")!.click();
  expect(opened).toHaveBeenCalledOnce();
});

it("closes through the shared dialog", async () => {
  const { el, host } = await mountWidget<TillCloudEmergencyDialog>("till-cloud-emergency-dialog", {
    entrance,
  });
  const closed = new Promise<Event>((resolve) =>
    host.addEventListener("close-cloud-emergency", resolve, { once: true }),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
  await closed;
  expect(el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.open).toBe(false);
});

it.each([390, 1024])(
  "puts Close at the window's left and Open here at its right on the shared row, in Spanish, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const { el } = await mountWidget<TillCloudEmergencyDialog>("till-cloud-emergency-dialog", {
      entrance,
    });
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(
      () => expectActionsSideBySide(row, [es["cloud_emergency.close"], es["cloud_emergency.open"]]),
      5_000,
    );
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-close]"));
  },
);

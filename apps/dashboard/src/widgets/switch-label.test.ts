import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { SwitchLabel } from "./switch-label.js";
import "./switch-label.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const ADDRESS = "https://box-abcd.waitron.local";
const SWITCH_PAGE = "https://box-abcd.waitron.local/handover/emergency";
/** A one-pixel image, so a held-back drawing has something to show. */
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function mount(printFrame = vi.fn<(view: Window) => void>()) {
  const { el } = await mountWidget<SwitchLabel>("dashboard-switch-label", {
    address: ADDRESS,
    printFrame,
  });
  const qr = () => el.shadowRoot!.querySelector<HTMLImageElement>("[data-test=label-qr]");
  await vi.waitFor(() => expect(qr()).not.toBeNull());
  return { el, qr: qr()!, printFrame };
}

const text = (el: SwitchLabel, test: string) =>
  el.shadowRoot!.querySelector(`[data-test=${test}]`)!.textContent!.trim();

describe("dashboard-switch-label", () => {
  it("shows a QR of the box's switch page, its name above and the address under it", async () => {
    const { el, qr } = await mount();
    await qr.decode();
    expect(qr.naturalWidth).toBe(320);
    expect(qr.getBoundingClientRect().width).toBe(192);
    expect(text(el, "label-name")).toBe("box-abcd.waitron.local");
    expect(text(el, "label-address")).toBe(SWITCH_PAGE);
    expect(text(el, "label-words")).toBe(
      "If the main box fails, scan this with any till or phone on the venue's network",
    );
    const figure = el.shadowRoot!.querySelector("figure")!;
    expect([...figure.children].map((child) => child.getAttribute("data-test"))).toEqual([
      "label-name",
      "label-qr",
      "label-address",
      "label-words",
    ]);
  });

  it("speaks Spanish in Spanish", async () => {
    setLocale("es");
    const { el } = await mount();
    expect(text(el, "label-words")).toBe(es["servers.switch_label_words"]);
  });

  it("prints the name, the QR, the address and the words through the frame it is given", async () => {
    const { el, qr, printFrame } = await mount();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-switch-label]")!.click();
    await vi.waitFor(() => expect(printFrame).toHaveBeenCalledTimes(1));
    const body = printFrame.mock.calls[0]![0].document.body;
    expect([...body.children].map((child) => child.tagName)).toEqual(["P", "IMG", "P", "P"]);
    expect(body.querySelector("img")!.getAttribute("src")).toBe(qr.src);
    expect([...body.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "box-abcd.waitron.local",
      SWITCH_PAGE,
      t("servers.switch_label_words"),
    ]);
    printFrame.mock.calls[0]![0].dispatchEvent(new Event("afterprint"));
  });

  it("never shows the QR of an address it was moved off while that QR was still being drawn", async () => {
    let finishFirst!: (qr: string) => void;
    const held = new Promise<string>((resolve) => (finishFirst = resolve));
    const drawQr = vi.fn((page: string) => (page === SWITCH_PAGE ? held : Promise.resolve(PIXEL)));
    const { el } = await mountWidget<SwitchLabel>("dashboard-switch-label", {
      address: ADDRESS,
      drawQr,
    });
    const other = "https://box-ef01.waitron.local";
    const shownQr = () =>
      el.shadowRoot!.querySelector<HTMLImageElement>("[data-test=label-qr]")?.getAttribute("src");
    el.address = other;
    await vi.waitFor(() => expect(shownQr()).toBe(PIXEL));
    expect(drawQr.mock.calls).toEqual([[SWITCH_PAGE], [`${other}/handover/emergency`]]);

    finishFirst("data:image/png;base64,stale");
    await held;
    await el.updateComplete;
    expect(shownQr()).toBe(PIXEL);
  });

  it.each(["light", "dark"] as const)(
    "draws Print quiet like Close while the QR is being made, then blue (%s theme)",
    async (theme) => {
      let made!: (qr: string) => void;
      const { el } = await mountWidget<SwitchLabel>(
        "dashboard-switch-label",
        {
          address: ADDRESS,
          drawQr: () => new Promise<string>((resolve) => (made = resolve)),
        },
        theme,
      );
      const button = (test: string) =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${test}]`)!;
      const fill = (host: Element) =>
        getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;
      const print = button("print-switch-label");
      const closeFill = fill(button("close-switch-label"));
      await print.updateComplete;
      expect(print.getAttribute("disabled")).not.toBeNull();
      expect(print.variant).toBe("secondary");
      expect(fill(print)).toBe(closeFill);
      made(PIXEL);
      await vi.waitFor(() => expect(print.getAttribute("disabled")).toBeNull());
      expect(print.variant).toBe("primary");
      expect(fill(print)).not.toBe(closeFill);
    },
  );

  it("closes, and says so", async () => {
    const { el } = await mount();
    const closed = vi.fn();
    el.addEventListener("wt-close", closed);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close-switch-label]")!.click();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });
});

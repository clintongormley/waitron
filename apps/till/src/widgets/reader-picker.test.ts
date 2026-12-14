import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import {
  cleanupWidgets,
  expectLoneActionAtLeft,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { TillReaderPicker } from "./reader-picker.js";
import type { ReaderOption } from "./reader-picker.js";

const readers: ReaderOption[] = [
  { id: "r1", name: "Front counter", provider: "stripe_terminal" },
  { id: "r2", name: "Bar", provider: "sumup_cloud" },
];

const query = (el: TillReaderPicker, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillReaderPicker, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

afterEach(cleanupWidgets);

describe("till-reader-picker", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-reader-picker")).toBeDefined();
  });

  it("renders every active reader by name", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers });
    expect(el.shadowRoot!.textContent).toContain("Front counter");
    expect(el.shadowRoot!.textContent).toContain("Bar");
  });

  it("choosing a reader emits reader-chosen with its id", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers });
    const spy = vi.fn();
    el.addEventListener("reader-chosen", (e) => spy((e as CustomEvent).detail));
    click(el, "[data-test=reader-r1]");
    expect(spy).toHaveBeenCalledWith({ readerId: "r1" });
  });

  it("uses the shared choice border and spacing", async () => {
    const { el, host } = await mountWidget<TillReaderPicker>("till-reader-picker", {
      readers,
      selectedReaderId: "r2",
    });
    host.style.setProperty("--wt-space-4", "23px");
    host.style.setProperty("--wt-color-border", "rgb(17, 31, 47)");
    const plain = query(el, "[data-test=reader-r1]")!;
    const selected = query(el, "[data-test=reader-r2]")!;
    expect(getComputedStyle(plain).borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(selected).borderTopColor).toBe("rgb(17, 31, 47)");
    expect(getComputedStyle(selected).paddingInlineStart).toBe("23px");
  });

  it("marks the currently-selected reader via aria-checked", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", {
      readers,
      selectedReaderId: "r2",
    });
    expect(
      (query(el, "[data-test=reader-r1]") as HTMLButtonElement).getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      (query(el, "[data-test=reader-r2]") as HTMLButtonElement).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("shows an empty-state message when there are no active readers", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers: [] });
    expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      t("reader_picker.empty"),
    );
    expect(query(el, "[role=menu]")).toBeNull();
  });

  it("emits reader-picker-cancel on Cancel, choosing nothing", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers });
    const chosen = vi.fn();
    const cancelled = vi.fn();
    el.addEventListener("reader-chosen", chosen);
    el.addEventListener("reader-picker-cancel", cancelled);
    click(el, ".cancel");
    expect(cancelled).toHaveBeenCalledOnce();
    expect(chosen).not.toHaveBeenCalled();
  });

  it("emits reader-picker-cancel when the dialog is dismissed with Escape, choosing nothing", async () => {
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers });
    const chosen = vi.fn();
    const cancelled = vi.fn();
    el.addEventListener("reader-chosen", chosen);
    el.addEventListener("reader-picker-cancel", cancelled);
    const closed = new Promise((resolve) =>
      el
        .shadowRoot!.querySelector("wt-dialog")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(chosen).not.toHaveBeenCalled();
  });
});

it.each([390, 1024])(
  "puts its lone Cancelar at the window's left on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const { el } = await mountWidget<TillReaderPicker>("till-reader-picker", { readers });
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectLoneActionAtLeft(row, es["action.cancel"]), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
  },
);

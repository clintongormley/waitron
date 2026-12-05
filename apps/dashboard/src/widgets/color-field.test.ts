import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { baseStyles } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { colourValueField, colourValueStyles, type ColourValueOptions } from "./color-field.js";

afterEach(cleanupWidgets);

/** A host for one colour value, with a probe painted with the base focus ring. */
@customElement("test-colour-value-host")
class ColourValueHost extends LitElement {
  static override styles = [baseStyles, colourValueStyles];
  @property({ attribute: false }) options!: ColourValueOptions;
  override render() {
    return html`${colourValueField(this.options)}<span
        class="probe"
        style="outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset)"
        >probe</span
      >`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "test-colour-value-host": ColourValueHost;
  }
}

describe("colourValueField", () => {
  const options = (extra: Partial<ColourValueOptions> = {}): ColourValueOptions => ({
    colour: "#f8f1e1",
    code: "#f8f1e1",
    name: "handSet.light.bg",
    pickerName: "handSetPicker.light.bg",
    label: "Page, light screens",
    codeLabel: "Page, light screens, colour code",
    error: "",
    busy: false,
    defaultHint: "Default · #007392",
    clearLabel: "Use default page colour",
    clear: vi.fn(),
    pick: vi.fn(),
    type: vi.fn(),
    ...extra,
  });
  const mountValue = (opts: ColourValueOptions) =>
    mountWidget<ColourValueHost>("test-colour-value-host", { options: opts });
  const picker = (el: ColourValueHost) =>
    el.shadowRoot!.querySelector<HTMLInputElement>('input[name="handSetPicker.light.bg"]')!;
  const codeField = (el: ColourValueHost) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="handSet.light.bg"]',
    )!;

  it.each(["Enter", "Space"])("opens the colour window from the square with %s", async (key) => {
    const { el } = await mountValue(options());
    const input = picker(el);
    const open = vi.fn();
    Object.defineProperty(input, "showPicker", { value: open, configurable: true });
    const square = el.shadowRoot!.querySelector<HTMLButtonElement>(
      'button[aria-label="Page, light screens"]',
    );
    expect(square).not.toBeNull();
    square!.focus();
    await userEvent.keyboard(key === "Space" ? "[Space]" : "{Enter}");
    expect(open).toHaveBeenCalledOnce();
    expect(input.tabIndex).toBe(-1);
  });

  it("clicks the native input when showPicker is unavailable", async () => {
    const { el } = await mountValue(options());
    const input = picker(el);
    Object.defineProperty(input, "showPicker", { value: undefined });
    const open = vi.spyOn(input, "click").mockImplementation(() => undefined);
    await page.getByRole("button", { name: "Page, light screens" }).click();
    expect(open).toHaveBeenCalledOnce();
  });

  it("clears a filled code once, returns focus to the code, and names its default when blank", async () => {
    const clear = vi.fn();
    const { el } = await mountValue(options({ clear }));
    const button = page.getByRole("button", { name: "Use default page colour" });
    await expect.element(button, { timeout: 1_500 }).toBeVisible();
    await button.click();
    expect(clear).toHaveBeenCalledOnce();
    const input = codeField(el).shadowRoot!.querySelector("input")!;
    expect(codeField(el).shadowRoot!.activeElement).toBe(input);

    el.options = options({ code: "", clear });
    await el.updateComplete;
    await expect.element(button).not.toBeInTheDocument();
    await expect
      .element(page.elementLocator(input))
      .toHaveAccessibleDescription("Default · #007392");
  });

  it.each(["16px", "32px"])("shows a whole colour code with %s browser text", async (rootSize) => {
    const rootStyle = document.documentElement.getAttribute("style");
    try {
      document.documentElement.style.fontSize = rootSize;
      const { el } = await mountValue(options());
      const field = codeField(el);
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      expect(getComputedStyle(input).fontSize).toBe(rootSize === "16px" ? "14px" : "28px");
      expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth);
    } finally {
      if (rootStyle === null) document.documentElement.removeAttribute("style");
      else document.documentElement.setAttribute("style", rootStyle);
    }
  });

  it("draws a picker and a compact code field named for the value", async () => {
    const { el } = await mountValue(options({ compact: true, code: "#F8F1E", error: "Bad code" }));
    const input = picker(el);
    expect(input.getAttribute("type")).toBe("color");
    expect(el.shadowRoot!.querySelector(".colour-square")!.getAttribute("aria-label")).toBe(
      "Page, light screens",
    );
    expect(input.value).toBe("#f8f1e1");
    const field = codeField(el);
    expect(field.hideLabel).toBe(true);
    expect(field.label).toBe("Page, light screens, colour code");
    expect(field.value).toBe("#F8F1E");
    expect(field.error).toBe("Bad code");
    expect(input.disabled).toBe(false);
    expect(field.disabled).toBe(false);
  });

  it("names the default within the empty compact code box", async () => {
    const { el } = await mountValue(options({ compact: true, code: "" }));
    const field = codeField(el);
    await field.updateComplete;
    expect(field.shadowRoot!.querySelector("input")!.placeholder).toBe("Default · #007392");
  });

  it("keeps the default visible when only spaces are entered in a blank code box", async () => {
    const { el } = await mountValue(options({ code: "" }));
    el.options = {
      ...el.options,
      type: (text) => {
        el.options = { ...el.options, code: text };
      },
    };
    await el.updateComplete;
    const input = codeField(el).shadowRoot!.querySelector("input")!;
    await page.elementLocator(input).fill("  ");
    expect(input.value).toBe("");
    expect(input.matches(":placeholder-shown")).toBe(true);
  });

  it("fits the whole default brand name and code in the phone field", async () => {
    const defaultHint = "Por defecto · Waitron #007392";
    const { el, host } = await mountValue(options({ code: "", defaultHint }));
    host.style.width = "324px";
    host.style.setProperty("--wt-font-size-md", "16px");
    const input = codeField(el).shadowRoot!.querySelector("input")!;
    expect(input.placeholder).toBe(defaultHint);
    const style = getComputedStyle(input, "::placeholder");
    const text = document.createElement("canvas").getContext("2d")!;
    text.font = style.font;
    const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(input);
    const available =
      input.clientWidth - parseFloat(paddingInlineStart) - parseFloat(paddingInlineEnd);
    expect(text.measureText(input.placeholder).width).toBeLessThanOrEqual(available);
  });

  it("reports a pick once and a typed code, and keeps both events inside", async () => {
    const opts = options();
    const { el } = await mountValue(opts);
    const outerInput = vi.fn();
    el.addEventListener("input", outerInput);
    const input = picker(el);
    input.value = "#123456";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    expect(opts.pick).toHaveBeenCalledTimes(1);
    expect(opts.pick).toHaveBeenCalledWith("#123456");
    expect(outerInput).not.toHaveBeenCalled();
    el.removeEventListener("input", outerInput);
    const outerChange = vi.fn();
    el.addEventListener("wt-change", outerChange);
    const inner = codeField(el).shadowRoot!.querySelector("input")!;
    await page.elementLocator(inner).fill("#abcdef");
    expect(opts.type).toHaveBeenLastCalledWith("#abcdef");
    expect(outerChange).not.toHaveBeenCalled();
  });

  it("keeps the error inside the colour code field width", async () => {
    const error = "Type a colour code such as #1e5b3a.";
    const { el, host } = await mountValue(options({ code: "#F8F1E", error }));
    host.style.width = "190px";
    await el.updateComplete;
    const field = codeField(el);
    const box = field.shadowRoot!.querySelector("[part=field]")!.getBoundingClientRect();
    const message = field.shadowRoot!.querySelector("[data-error]")!;
    expect(message.textContent).toBe(error);
    const range = document.createRange();
    range.selectNodeContents(message);
    expect(range.getClientRects().length).toBeGreaterThan(1);
    for (const line of range.getClientRects())
      expect(line.right).toBeLessThanOrEqual(box.right + 1);
  });

  it("uses the ordinary field font and shows the code in capitals without changing its value", async () => {
    const { el } = await mountValue(options({ code: "#f8f1e1", error: "Bad code" }));
    const field = codeField(el);
    const input = field.shadowRoot!.querySelector("input")!;
    const message = field.shadowRoot!.querySelector("[data-error]")!;
    expect(getComputedStyle(input).fontFamily).toBe(getComputedStyle(message).fontFamily);
    expect(getComputedStyle(input).fontWeight).toBe(getComputedStyle(message).fontWeight);
    expect(getComputedStyle(input).textTransform).toBe("uppercase");
    expect(input.value).toBe("#f8f1e1");
  });

  it("rounds the colour square with the 8 px radius token", async () => {
    const { el } = await mountValue(options());
    const square = el.shadowRoot!.querySelector(".colour-square")!;
    expect(getComputedStyle(square).borderRadius).toBe(
      getComputedStyle(el).getPropertyValue("--wt-radius-md").trim(),
    );
  });

  it("disables both while busy", async () => {
    const { el } = await mountValue(options({ busy: true }));
    expect(picker(el).disabled).toBe(true);
    expect(codeField(el).disabled).toBe(true);
  });

  it("rings the focused picker with the base focus ring", async () => {
    const { el } = await mountValue(options());
    const input = el.shadowRoot!.querySelector<HTMLButtonElement>(".colour-square")!;
    expect(getComputedStyle(input).outlineStyle).toBe("none");
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(input);
    const probe = getComputedStyle(el.shadowRoot!.querySelector(".probe")!);
    const ring = getComputedStyle(input);
    expect(probe.outlineOffset).toBe("2px");
    expect(ring.outlineColor).toBe(probe.outlineColor);
    expect(ring.outlineOffset).toBe(probe.outlineOffset);
  });
});

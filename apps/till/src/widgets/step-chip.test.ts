import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { LitElement, html } from "lit";
import type { TableWarning } from "../state/table-signals.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { warningChip, stepChipStyles } from "./step-chip.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

class StepChipHost extends LitElement {
  static override styles = stepChipStyles;
  static override properties = {
    step: { attribute: false },
    onDone: { attribute: false },
    now: { attribute: false },
  };
  declare step: TableWarning;
  declare onDone: () => void;
  declare now: number;
  override render() {
    return html`${warningChip(this.step, this.now, this.onDone)}`;
  }
}
customElements.define("step-chip-test-host", StepChipHost);

const warning: TableWarning = {
  kind: "no_order_yet",
  dueAt: "2026-10-22T21:42:00.000Z",
};

async function mount(
  step: TableWarning = warning,
  onDone: () => void = () => {},
  now = Date.parse(warning.dueAt),
) {
  const { el, host } = await mountWidget<StepChipHost>("step-chip-test-host", {
    step,
    onDone,
    now,
  });
  const root = el.shadowRoot!;
  return {
    el,
    host,
    chip: root.querySelector<HTMLElement>(".step-chip")!,
    name: root.querySelector<HTMLElement>(".step-name")!,
    done: root.querySelector<HTMLButtonElement>("button.step-done")!,
  };
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  setLocale("en");
  cleanupWidgets();
});

describe("warningChip", () => {
  it("updates elapsed time at the minute boundary and names the action", async () => {
    const { el, name, done } = await mount(warning, () => {}, Date.parse(warning.dueAt) + 299_999);
    expect(name.textContent!.trim()).toBe("Take the order · 4 min ago");
    el.now += 1;
    await el.updateComplete;
    expect(name.textContent!.trim()).toBe("Take the order · 5 min ago");
    expect(done.getAttribute("aria-label")).toBe("Snooze 5 min · Take the order");
  });

  it("paints each segment from its token", async () => {
    const { el, host, chip, name, done } = await mount();
    const tokens = {
      "--wt-color-warning": "rgb(1, 2, 3)",
      "--wt-color-tab-warning-tint": "rgb(4, 5, 6)",
      "--wt-color-surface-raised": "rgb(7, 8, 9)",
      "--wt-color-text": "rgb(10, 11, 12)",
      "--wt-radius-sm": "7px",
      "--wt-font-size-sm": "13px",
      "--wt-font-weight-bold": "800",
    };
    for (const [token, value] of Object.entries(tokens)) host.style.setProperty(token, value);
    await el.updateComplete;
    const chipStyle = getComputedStyle(chip);
    expect(chipStyle.borderTopColor).toBe(tokens["--wt-color-warning"]);
    expect(chipStyle.borderTopWidth).toBe("1px");
    expect(chipStyle.borderTopStyle).toBe("solid");
    expect(chipStyle.borderTopLeftRadius).toBe(tokens["--wt-radius-sm"]);
    const nameStyle = getComputedStyle(name);
    expect(nameStyle.backgroundColor).toBe(tokens["--wt-color-tab-warning-tint"]);
    expect(nameStyle.color).toBe(tokens["--wt-color-text"]);
    const doneStyle = getComputedStyle(done);
    expect(doneStyle.backgroundColor).toBe(tokens["--wt-color-surface-raised"]);
    expect(doneStyle.color).toBe(tokens["--wt-color-text"]);
    expect(doneStyle.borderLeftColor).toBe(tokens["--wt-color-warning"]);
    expect(doneStyle.borderLeftWidth).toBe("1px");
    expect(doneStyle.borderLeftStyle).toBe("solid");
    for (const style of [nameStyle, doneStyle]) {
      expect(style.fontSize).toBe(tokens["--wt-font-size-sm"]);
      expect(style.fontWeight).toBe(tokens["--wt-font-weight-bold"]);
    }
  });

  it("holds Snooze to the touch-target width even when its label is narrow", async () => {
    const { el, host, done } = await mount();
    host.style.setProperty("--wt-space-3", "0px");
    host.style.setProperty("--wt-tap-min", "80px");
    await el.updateComplete;
    const box = done.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(80);
    expect(box.height).toBeGreaterThanOrEqual(80);
  });

  it("fits the Spanish action inside the chip at 320 px", async () => {
    await page.viewport(320, 900);
    try {
      setLocale("es");
      const { host, chip, name, done } = await mount();
      host.style.width = "100%";
      expect(window.innerWidth).toBe(320);
      expect(name.textContent!.trim()).toContain(es["floor.take_order"]);
      const chipBox = chip.getBoundingClientRect();
      expect(chipBox.right).toBeLessThanOrEqual(320);
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
      expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(chipBox.right);
      expect(done.getBoundingClientRect().right).toBeLessThanOrEqual(chipBox.right);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("reads the warning and action in Spanish", async () => {
    setLocale("es");
    const { name, done } = await mount();
    expect(name.textContent!.trim()).toBe(`${es["floor.take_order"]} · hace 0 min`);
    expect(done.textContent!.trim()).toBe(es["floor.snooze_warning"]);
    expect(done.getAttribute("aria-label")).toBe(
      `${es["floor.snooze_warning"]} · ${es["floor.take_order"]}`,
    );
  });
});

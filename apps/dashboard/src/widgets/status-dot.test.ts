import { html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import type { WtDataTable } from "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { cleanupWidgets, computedColour, mountWidget } from "./test-helpers.js";
import type { StatusDot } from "./status-dot.js";
import "./status-dot.js";

afterEach(cleanupWidgets);

function computedLength(root: ShadowRoot | HTMLElement, value: string): number {
  const probe = document.createElement("span");
  probe.style.display = "block";
  probe.style.width = value;
  root.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

async function mountDot(tone: StatusDot["tone"]) {
  const { el, host } = await mountWidget<StatusDot>("dashboard-status-dot", { tone });
  return { dot: el, host };
}

describe("the status dot", () => {
  it.each([
    ["success", "var(--wt-color-success)"],
    ["warning", "var(--wt-color-warning)"],
    ["danger", "var(--wt-color-danger)"],
    ["primary", "var(--wt-color-primary)"],
    ["muted", "var(--wt-color-text-muted)"],
  ] as const)("paints a %s dot from %s as a small round dot", async (tone, token) => {
    const { dot, host } = await mountDot(tone);
    const style = getComputedStyle(dot);
    expect(style.backgroundColor).toBe(computedColour(dot.shadowRoot!, token));
    const size = computedLength(host, "var(--wt-space-2)");
    expect(dot.getBoundingClientRect().width).toBe(size);
    expect(dot.getBoundingClientRect().height).toBe(size);
    expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(size / 2);
    expect(style.display).toBe("inline-block");
  });

  it("draws a hollow dot as a muted ring with no fill", async () => {
    const { dot } = await mountDot("hollow");
    const style = getComputedStyle(dot);
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.borderTopColor).toBe(
      computedColour(dot.shadowRoot!, "var(--wt-color-text-muted)"),
    );
    expect(Number.parseFloat(style.borderTopWidth)).toBeGreaterThan(0);
  });

  it("draws a busy dot as the small decorative spinner's full ring", async () => {
    const { dot, host } = await mountDot("busy");
    const spinner = dot.shadowRoot!.querySelector("wt-spinner")!;
    expect(spinner.decorative).toBe(true);
    await spinner.updateComplete;
    const ring = spinner.shadowRoot!.querySelector<HTMLElement>(".ring")!;
    const size = computedLength(host, "var(--wt-font-size-sm)");
    expect(ring.getBoundingClientRect().width).toBe(size);
    expect(ring.getBoundingClientRect().height).toBe(size);
    expect(getComputedStyle(dot).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps no spinner for a dot that is not busy", async () => {
    const { dot } = await mountDot("busy");
    dot.tone = "success";
    await dot.updateComplete;
    expect(dot.shadowRoot!.querySelector("wt-spinner")).toBeNull();
  });

  it("is hidden from assistive technology", async () => {
    const { dot } = await mountDot("success");
    expect(dot.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps its look inside a data table's cell", async () => {
    const { el: table, host } = await mountWidget<WtDataTable>("wt-data-table", {
      ariaLabel: "Jobs",
      rows: [{}],
      columns: [
        {
          key: "status",
          label: "Status",
          cell: () => html`<dashboard-status-dot tone="danger"></dashboard-status-dot>Failed`,
        },
      ],
    });
    await table.updateComplete;
    const dot = table.shadowRoot!.querySelector<StatusDot>("dashboard-status-dot")!;
    await dot.updateComplete;
    expect(getComputedStyle(dot).backgroundColor).toBe(
      computedColour(table.shadowRoot!, "var(--wt-color-danger)"),
    );
    expect(dot.getBoundingClientRect().width).toBe(computedLength(host, "var(--wt-space-2)"));
  });
});

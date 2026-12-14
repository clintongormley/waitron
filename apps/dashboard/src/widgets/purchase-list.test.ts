import { useLocale } from "../testing/locale-setup.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { regimeName } from "../i18n/domain.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";
import { PurchaseList } from "./purchase-list.js";

useLocale("es-ES");

afterEach(cleanupWidgets);

function tokenColour(root: ShadowRoot, token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  root.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function dangerColour(root: ShadowRoot): string {
  return tokenColour(root, "--wt-color-danger");
}

function invoice(overrides: Partial<PurchaseInvoice> = {}): PurchaseInvoice {
  return {
    id: "pi-1",
    supplierTaxId: "B12345678",
    supplierName: "Westfield Distribution Ltd",
    supplierInvoiceNumber: "F-2026/001",
    issuedOn: "2026-08-10",
    receivedOn: "2026-08-12",
    total: "121.00",
    regime: "general",
    deductibleProportion: "100.00",
    note: null,
    lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" }],
    ...overrides,
  };
}

describe("purchase-list", () => {
  it("keeps a row's Delete secondary at rest and turns it red only on hover", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    const trigger = el.shadowRoot!.querySelector<HTMLElement & { variant: string }>(
      "[data-test=delete-pi-1]",
    )!;
    expect(trigger.variant).toBe("secondary");
    const inner = trigger.shadowRoot!.querySelector("button")!;
    const red = dangerColour(trigger.shadowRoot!);
    expect(getComputedStyle(inner).borderTopColor).not.toBe(red);
    expect(getComputedStyle(inner).color).not.toBe(red);
    await userEvent.hover(inner);
    expect(getComputedStyle(inner).borderTopColor).toBe(red);
    expect(getComputedStyle(inner).color).toBe(red);
  });

  it("keeps a row's Edit secondary at rest and gives it the primary accent on hover", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    const trigger = el.shadowRoot!.querySelector<HTMLElement & { variant: string }>(
      "[data-test=edit-pi-1]",
    )!;
    expect(trigger.variant).toBe("secondary");
    const inner = trigger.shadowRoot!.querySelector("a")!;
    const primary = tokenColour(trigger.shadowRoot!, "--wt-color-primary");
    const primaryText = tokenColour(trigger.shadowRoot!, "--wt-color-primary-text");
    const red = dangerColour(trigger.shadowRoot!);
    expect(getComputedStyle(inner).borderTopColor).not.toBe(primary);
    await userEvent.hover(inner);
    expect(getComputedStyle(inner).borderTopColor).toBe(primary);
    expect(getComputedStyle(inner).color).toBe(primaryText);
    expect(getComputedStyle(inner).borderTopColor).not.toBe(red);
    expect(getComputedStyle(inner).color).not.toBe(red);
  });

  it("draws a row's Edit and Delete at one shared minimum width", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    // Fixed-width glyphs let the longer label outgrow the minimum on different platforms.
    el.style.setProperty("--wt-font-family", "var(--wt-font-family-mono)");
    const edit = el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-pi-1]")!;
    const remove = el.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-pi-1]")!;
    expect(edit.textContent!.trim().length).not.toBe(remove.textContent!.trim().length);
    for (const button of [edit, remove]) {
      expect(getComputedStyle(button).minWidth).toMatch(/^[1-9][\d.]*px$/);
    }
    expect(getComputedStyle(edit).minWidth).toBe(getComputedStyle(remove).minWidth);
    expect(edit.getBoundingClientRect().width).toBe(remove.getBoundingClientRect().width);
  });

  it("marks both wide card actions as opening a further step", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    const edit = el.shadowRoot!.querySelector("[data-test=edit-pi-1]")!;
    const remove = el.shadowRoot!.querySelector("[data-test=delete-pi-1]")!;
    expect([edit.textContent?.trim(), remove.textContent?.trim()]).toEqual([
      "Editar…",
      "Eliminar…",
    ]);
  });

  it("renders one wt-card row per invoice", async () => {
    const invoices = [invoice({ id: "a" }), invoice({ id: "b" }), invoice({ id: "c" })];
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", { invoices });
    expect(el.shadowRoot!.querySelectorAll("wt-card[data-test=row]").length).toBe(3);
  });

  it("shows the supplier, invoice number, received date and total", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    const text = el.shadowRoot!.querySelector("[data-test=row]")!.textContent!;
    expect(text).toContain("Westfield Distribution Ltd");
    expect(text).toContain("F-2026/001");
    expect(text).toContain("12 ago 2026");
    expect(text).toContain("121,00\u00a0€");
  });

  it("writes the total as English writes euros", async () => {
    setLocale("en-GB");
    try {
      const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
        invoices: [invoice({ total: "1210.50" })],
      });
      expect(el.shadowRoot!.querySelector("[data-test=row] .total")!.textContent).toBe("€1,210.50");
    } finally {
      setLocale("es-ES");
    }
  });

  it("shows the localised regime name, not the raw token", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ regime: "equivalence_surcharge" })],
    });
    const text = el.shadowRoot!.querySelector("[data-test=row]")!.textContent!;
    expect(text).toContain(regimeName("equivalence_surcharge", "es-ES"));
    expect(text).not.toContain("equivalence_surcharge");
  });

  it("draws the regime as a grey status badge", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ regime: "equivalence_surcharge" })],
    });
    const regime = el.shadowRoot!.querySelector<HTMLElement & { tone?: string }>(
      "[data-test=regime]",
    )!;
    expect([regime.localName, regime.tone, regime.textContent?.trim()]).toEqual([
      "wt-lozenge",
      "neutral",
      regimeName("equivalence_surcharge", "es-ES"),
    ]);
  });

  it("centres the regime badge on the invoice details line at desktop width", async () => {
    const { el, host } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    host.style.inlineSize = "960px";
    const root = el.shadowRoot!;
    const centre = (rect: DOMRect) => rect.top + rect.height / 2;
    const words = document.createRange();
    words.selectNodeContents(root.querySelector(".total")!);
    const badge = root.querySelector("[data-test=regime]")!.getBoundingClientRect();
    expect(badge.top).toBeLessThan(words.getBoundingClientRect().bottom);
    expect(Math.abs(centre(badge) - centre(words.getBoundingClientRect()))).toBeLessThanOrEqual(1);
  });

  it("fits each invoice summary and routes both phone menu actions to its own invoice", async () => {
    const { el, host } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [
        invoice({ id: "a" }),
        invoice({ id: "b", supplierInvoiceNumber: "B-2", regime: "equivalence_surcharge" }),
      ],
      narrow: true,
    });
    host.style.inlineSize = "390px";
    const table = el.shadowRoot!.querySelector("wt-data-table");
    expect(table).not.toBeNull();
    await expect.poll(() => table!.hasAttribute("phone-rows")).toBe(true);
    const row = table!.shadowRoot!.querySelector('[data-row-key="b"]')!;
    expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe(
      "Westfield Distribution Ltd",
    );
    expect(row.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe("121,00\u00a0€");
    const detail = row.querySelector('[part="phone-row-detail"]')!;
    expect(detail.textContent).toContain("B-2");
    expect(detail.textContent).toContain("12 ago 2026");
    const regime = detail.querySelector("wt-lozenge")!;
    expect(regime.textContent?.trim()).toBe(regimeName("equivalence_surcharge", "es-ES"));
    expect(regime.getBoundingClientRect().right).toBeLessThanOrEqual(
      row.getBoundingClientRect().right,
    );
    const menu = row.querySelector("wt-row-actions")!;
    const actions = vi.fn();
    el.addEventListener("edit-purchase", actions);
    el.addEventListener("delete-purchase", actions);
    const openPurchase = row.querySelector("a.row-activate")!;
    expect(openPurchase?.getAttribute("href")).toBe("/purchases/purchase/b");
    expect(openPurchase).toHaveAccessibleName(
      `${t("action.edit", "es-ES")}: Westfield Distribution Ltd`,
    );
    await userEvent.click(openPurchase);
    expect(actions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "edit-purchase",
        detail: expect.objectContaining({ id: "b" }),
      }),
    );
    expect(menu.querySelector("a[data-test=edit-b]")?.getAttribute("href")).toBe(
      "/purchases/purchase/b",
    );
    for (const event of ["edit", "delete"]) {
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await userEvent.click(menu.querySelector(`[data-test=${event}-b]`)!);
      expect(actions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: `${event}-purchase`,
          detail: expect.objectContaining({ id: "b" }),
        }),
      );
    }
    expect(actions).toHaveBeenCalledTimes(3);

    host.style.inlineSize = "320px";
    const words = regime.shadowRoot!.querySelector("span")!;
    expect(getComputedStyle(words).getPropertyValue("text-wrap-mode")).toBe("wrap");
    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
  });

  it("emits edit-purchase with the invoice id when a row's Edit control is clicked", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ id: "pi-42" })],
    });
    const edit = el.shadowRoot!.querySelector("[data-test=edit-pi-42]")!;
    const link = edit.shadowRoot!.querySelector("a")!;
    expect(link?.getAttribute("href")).toBe("/purchases/purchase/pi-42");
    const opened: unknown[] = [];
    el.addEventListener("edit-purchase", (event) => opened.push((event as CustomEvent).detail));
    await userEvent.click(link);
    expect(opened).toEqual([expect.objectContaining({ id: "pi-42" })]);
  });

  it("leaves Ctrl-click on wide Edit to the browser", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice()],
    });
    const edit = el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-pi-1]")!;
    const open = vi.fn();
    el.addEventListener("edit-purchase", open);
    const click = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      ctrlKey: true,
    });
    edit.dispatchEvent(click);
    expect(open).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(false);
  });

  function del(el: PurchaseList, id: string): HTMLElement {
    return el.shadowRoot!.querySelector<HTMLElement>(`[data-test=delete-${id}]`)!;
  }

  it("emits delete-purchase with the pressed row's invoice id on one press, keeping its label", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ id: "a" }), invoice({ id: "b", supplierInvoiceNumber: "B-2" })],
    });
    const deleted: unknown[] = [];
    el.addEventListener("delete-purchase", (event) => deleted.push((event as CustomEvent).detail));
    del(el, "b").click();
    await el.updateComplete;
    expect(deleted).toEqual([{ id: "b" }]);
    const control = del(el, "b");
    expect(control.textContent!.trim()).toBe(t("action.delete_dialog", "es-ES"));
    expect(control.getAttribute("aria-label")).toBe(`${t("action.delete_dialog", "es-ES")} B-2`);
  });

  it("emits edit-purchase and delete-purchase as bubbling, composed events", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ id: "pi-9" })],
    });
    const edit = new Promise<Event>((resolve) => el.addEventListener("edit-purchase", resolve));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-pi-9]")!.click();
    const editEvent = await edit;
    expect(editEvent.bubbles).toBe(true);
    expect(editEvent.composed).toBe(true);

    const deleted = new Promise<Event>((resolve) =>
      el.addEventListener("delete-purchase", resolve),
    );
    del(el, "pi-9").click();
    const delEvent = await deleted;
    expect(delEvent.bubbles).toBe(true);
    expect(delEvent.composed).toBe(true);
  });

  it("renders no rows for an empty invoices list", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", { invoices: [] });
    expect(el.shadowRoot!.querySelectorAll("[data-test=row]").length).toBe(0);
  });
});

describe("purchase-list refreshes", () => {
  it("renders a replaced invoices list", async () => {
    const { el } = await mountWidget<PurchaseList>("dashboard-purchase-list", {
      invoices: [invoice({ id: "a" })],
    });
    el.invoices = [
      invoice({ id: "a" }),
      invoice({ id: "b", supplierName: "Northern Cellars Ltd" }),
    ];
    await el.updateComplete;
    const rows = el.shadowRoot!.querySelectorAll("wt-card[data-test=row]");
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain("Northern Cellars Ltd");
  });
});

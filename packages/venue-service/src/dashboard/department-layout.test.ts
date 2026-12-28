import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import {
  cleanupDepartmentEditors,
  departmentActions,
  mountDepartmentEditor,
  selectDepartmentTab,
  supplyReceiptEditor,
} from "../testing/department-edit-fixture.js";
import { cleanupZoneEditors, mountZoneEditor } from "../testing/zone-edit-fixture.js";

afterEach(() => {
  cleanupDepartmentEditors();
  cleanupZoneEditors();
  setLocale("en");
});
function inside(element: Element, bounds: DOMRect) {
  const rect = element.getBoundingClientRect();
  expect(rect.width, "the control is visible").toBeGreaterThan(0);
  expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 1);
  expect(rect.right).toBeLessThanOrEqual(bounds.right + 1);
}
async function expectWholeLabels(control: HTMLElementTagNameMap["wt-segmented-control"]) {
  await control.updateComplete;
  const buttons = control.shadowRoot!.querySelectorAll("button");
  expect(buttons.length).toBeGreaterThan(1);
  for (const button of buttons) {
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    let label = walker.nextNode();
    while (label && !label.textContent?.trim()) label = walker.nextNode();
    const range = document.createRange();
    range.selectNodeContents(label!);
    expect(range.getClientRects().length, label!.textContent!).toBeLessThanOrEqual(2);
    const icon = button.querySelector("wt-icon");
    if (icon) {
      const arrow = icon.getBoundingClientRect();
      const words = range.getBoundingClientRect();
      expect(arrow.right).toBeLessThan(words.left);
      expect(arrow.top < words.bottom && arrow.bottom > words.top).toBe(true);
    }
    for (const word of label!.textContent!.matchAll(/\S+/g)) {
      range.setStart(label!, word.index);
      range.setEnd(label!, word.index + word[0].length);
      expect(range.getClientRects().length, word[0]).toBe(1);
    }
  }
}

describe.each(["light", "dark"] as const)("department phone bounds (%s)", (theme) => {
  it.each(["en", "es"] as const)("the department heading and fields fit (%s)", async (locale) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(390, 1100);
      setLocale(locale);
      const { el, form } = await mountDepartmentEditor(undefined, theme);
      el.model = structuredClone(el.model);
      el.model.departments[0]!.name = "Restaurante".repeat(20);
      el.model.takeawayVat = true;
      el.requestUpdate();
      await el.updateComplete;

      await form.updateComplete;
      expect(window.innerWidth).toBe(390);
      const native = el;
      const bounds = native.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(390);
      const heading = el.shadowRoot!.querySelector("h1")!;
      inside(heading, bounds);
      expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
      const text = document.createRange();
      text.selectNodeContents(heading);
      expect(text.getClientRects().length).toBeGreaterThan(1);
      const fields = form.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
      await fields.updateComplete;
      for (const field of form.shadowRoot!.querySelectorAll("wt-input")) inside(field, bounds);
      await selectDepartmentTab(form, "service");
      await page.viewport(844, 390);
      const panel = el.shadowRoot!.querySelector(".body")!;
      expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
      await page.viewport(390, 1100);
      for (const field of fields.shadowRoot!.querySelectorAll("wt-segmented-control, wt-switch"))
        inside(field, bounds);
      if (locale === "es") {
        const dining = fields.shadowRoot!.querySelector<
          HTMLElementTagNameMap["wt-segmented-control"]
        >("wt-segmented-control[name=dining]");
        expect(dining).not.toBeNull();
        await expectWholeLabels(dining!);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
  it.each(["en", "es"] as const)("the Transfers tab's fields fit (%s)", async (locale) => {
    const old = [window.innerWidth, window.innerHeight];
    try {
      await page.viewport(390, 1100);
      setLocale(locale);
      const { el, form } = await mountDepartmentEditor(undefined, theme);
      el.model = structuredClone(el.model);
      el.model.departments[1]!.name = "Delicatessen".repeat(20);
      el.requestUpdate();
      await el.updateComplete;
      await form.updateComplete;
      await selectDepartmentTab(form, "transfers");
      expect(window.innerWidth).toBe(390);
      const bounds = el.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(390);
      inside(form.shadowRoot!.querySelector("wt-tabs")!, bounds);
      const section = form.shadowRoot!.querySelector("[data-test=transfers-section]")!;
      inside(section.querySelector("h2")!, bounds);
      const destinations = [...section.querySelectorAll(".destination")];
      expect(destinations).toHaveLength(1);
      for (const destination of destinations) {
        expect(destination.scrollWidth).toBeLessThanOrEqual(destination.clientWidth);
        const text = document.createRange();
        text.setStartAfter(destination.querySelector("input")!);
        text.setEnd(destination, destination.childNodes.length);
        expect(text.getClientRects().length).toBeGreaterThan(1);
      }
      for (const field of [
        ...destinations,
        section.querySelector("fieldset")!,
        section.querySelector("wt-combobox")!,
        ...departmentActions(form).children,
      ])
        inside(field, bounds);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(old[0]!, old[1]!);
    }
  });
  it.each(["en", "es"] as const)(
    "long zone names wrap without hiding controls (%s)",
    async (locale) => {
      const old = [window.innerWidth, window.innerHeight];
      try {
        await page.viewport(390, 1100);
        setLocale(locale);
        const { el, modal } = await mountZoneEditor(undefined, theme);
        const model = structuredClone(el.model);
        model.zones[0]!.name = "Terraza".repeat(20);
        el.model = model;
        await el.updateComplete;
        await modal.updateComplete;
        expect(window.innerWidth).toBe(390);
        const native = modal.shadowRoot!.querySelector("dialog")!;
        const bounds = native.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(390);
        const heading = modal.shadowRoot!.querySelector("h2")!;
        inside(heading, bounds);
        expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
        const text = document.createRange();
        text.selectNodeContents(heading);
        expect(text.getClientRects().length).toBeGreaterThan(1);
        inside(el.shadowRoot!.querySelector("wt-input")!, bounds);
        const fields = el.shadowRoot!.querySelector("dashboard-service-settings-fields")!;
        await fields.updateComplete;
        const controls = [...fields.shadowRoot!.querySelectorAll("wt-segmented-control")];
        expect(controls.map((control) => control.name)).toEqual([
          "orderStart",
          "paidWhen",
          "collectionNumber",
        ]);
        for (const field of controls) {
          inside(field, bounds);
          if (locale === "es") await expectWholeLabels(field);
        }
        for (const action of el.shadowRoot!.querySelector("wt-form-actions")!.children)
          inside(action, bounds);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
      } finally {
        await page.viewport(old[0]!, old[1]!);
      }
    },
  );
});

it("on a wide screen the Receipts tab uses the page's width while Details stays form-width", async () => {
  const old = [window.innerWidth, window.innerHeight];
  try {
    await page.viewport(1280, 900);
    const { el, form } = await mountDepartmentEditor();
    await supplyReceiptEditor(el, form);
    await el.updateComplete;
    expect(window.innerWidth).toBe(1280);
    const body = el.shadowRoot!.querySelector(".body")!.getBoundingClientRect();
    const details = form.shadowRoot!.querySelector("[slot=details]")!.getBoundingClientRect();
    const probe = form.shadowRoot!.appendChild(document.createElement("div"));
    probe.style.width = "var(--wt-form-max-width)";
    const formWidth = probe.getBoundingClientRect().width;
    probe.remove();
    expect(formWidth).toBeGreaterThan(0);
    expect(details.width).toBeLessThanOrEqual(formWidth + 1);
    await selectDepartmentTab(form, "receipt");
    const strip = form.shadowRoot!.querySelector("wt-tabs")!.getBoundingClientRect();
    const receipt = form.shadowRoot!.querySelector("[slot=receipt]")!.getBoundingClientRect();
    expect(receipt.width).toBeGreaterThan(formWidth + 1);
    expect(receipt.right).toBeLessThanOrEqual(body.right + 1);
    await selectDepartmentTab(form, "details");
    expect(form.shadowRoot!.querySelector("wt-tabs")!.getBoundingClientRect().width).toBe(
      strip.width,
    );
  } finally {
    await page.viewport(old[0]!, old[1]!);
  }
});

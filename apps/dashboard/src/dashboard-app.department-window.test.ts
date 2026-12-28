import { afterEach, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "./i18n/t.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { departmentForm, mountReceiptTab } from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  history.replaceState(null, "", "/");
});

it.each([
  ["details", 390, "en-GB"],
  ["service", 390, "en-GB"],
  ["receipt", 390, "en-GB"],
  ["transfers", 390, "en-GB"],
  ["receipt", 1280, "en-GB"],
  ["service", 390, "es-ES"],
] as const)("keeps %s controls fixed at %ipx (%s)", async (tab, width, locale) => {
  const viewport = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(width, 844);
  const { app, department, editor } = await mountReceiptTab({
    locale,
    zones: Array.from({ length: 6 }, (_, i) => ({
      id: "z" + i,
      name: "Zone " + i,
      departmentId: "bar",
      departmentName: "Bar",
      serviceMode: "table_tab",
    })),
    departments: [
      { id: "bar", name: "Bar" },
      { id: "dining", name: "Dining room" },
    ],
  });
  const form = departmentForm(app)!;
  const tabs = form.shadowRoot!.querySelector("wt-tabs")!;
  await tabs.updateComplete;
  await userEvent.click(page.elementLocator(tabs.shadowRoot!.querySelector(`[data-key=${tab}]`)!));
  await expect.poll(() => form.tab).toBe(tab);
  await department.updateComplete;
  const body = app.shadowRoot!.querySelector<HTMLElement>("main.main")!;
  const panel = form.shadowRoot!.querySelector<HTMLElement>(`[slot=${tab}]`)!;
  const filler = document.createElement("div");
  filler.style.height = "1800px";
  panel.append(filler);
  const heading = department.shadowRoot!.querySelector("h1")!;
  const strip = tabs.shadowRoot!.querySelector(".tab-row")!;
  const rows = department.shadowRoot!.querySelectorAll("wt-form-actions");
  expect(rows).toHaveLength(1);
  const actions = rows[0]!;
  const controls = [...actions.querySelectorAll("wt-button")];
  expect(controls).toHaveLength(2);
  expect(editor.shadowRoot!.querySelectorAll("wt-form-actions")).toHaveLength(0);
  for (const control of controls) {
    await control.updateComplete;
    const native = control.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    expect(native.width).toBeGreaterThan(0);
    expect(native.height).toBeGreaterThan(0);
    expect(native.left).toBeGreaterThanOrEqual(0);
    expect(native.right).toBeLessThanOrEqual(width);
  }
  body.scrollTop = 0;
  const save = controls[1]!.getBoundingClientRect();
  expect(department.shadowRoot!.elementFromPoint(save.right - 17, save.top + 12)).toBe(controls[1]);
  const before = actions.getBoundingClientRect().top;
  const contentBefore = filler.getBoundingClientRect().top;
  body.scrollTop = 400;
  expect(body.scrollTop).toBe(400);
  expect(filler.getBoundingClientRect().top).toBe(contentBefore - 400);
  expect(actions.getBoundingClientRect().top).toBe(before);
  expect(strip.getBoundingClientRect().top).toBe(body.getBoundingClientRect().top);
  expect(heading.getBoundingClientRect().bottom).toBeLessThan(0);
  expect(heading.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    strip.getBoundingClientRect().top,
  );
  expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(844);
});

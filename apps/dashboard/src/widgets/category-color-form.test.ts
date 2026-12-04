import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogMessageOf,
  expectMessageAboveButtons,
  mountWidget,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { CategoryColorForm } from "./category-color-form.js";
import "./category-color-form.js";

afterEach(cleanupWidgets);

async function colorForm(props: Partial<CategoryColorForm> = {}) {
  const { el } = await mountWidget<CategoryColorForm>("dashboard-category-color-form", {
    open: true,
    heading: "Colour of Drinks",
    color: "red",
    ...props,
  });
  return el;
}
const modal = (el: CategoryColorForm) => el.shadowRoot!.querySelector("wt-modal")!;
const bottomOf = (el: CategoryColorForm) => dialogMessageOf(modal(el));
const chooser = (el: CategoryColorForm) => el.shadowRoot!.querySelector("wt-colour-chooser")!;
const action = (el: CategoryColorForm, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test="${name}"]`)!;
const colorError = (el: CategoryColorForm) => chooser(el).error;
async function choose(el: CategoryColorForm, value: string) {
  const field = chooser(el);
  field.show();
  field.shadowRoot!.querySelector<HTMLElement>(`[data-value="${value}"]`)!.click();
  await el.updateComplete;
}
function listen(el: CategoryColorForm) {
  const sent: unknown[] = [];
  el.addEventListener("wt-choose", (event) => sent.push((event as CustomEvent).detail));
  el.addEventListener("wt-cancel", () => sent.push("cancel"));
  return sent;
}

it("opens a compact modal holding its colour, with Save quiet until it changes", async () => {
  const el = await colorForm();
  expect(modal(el).getAttribute("size")).toBe("compact");
  expect(modal(el).heading).toBe("Colour of Drinks");
  expect(chooser(el).value).toBe("red");
  expect(chooser(el).name).toBe("category-color");
  expect(action(el, "save").disabled).toBe(true);
  expect(action(el, "cancel").textContent!.trim()).toBe(t("action.cancel"));
});

it.each([undefined, null] as const)(
  "makes room for the desktop palette below the field (inherited colour %s)",
  async (inheritedColor) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1280, 844);
    try {
      const el = await colorForm({ inheritedColor });
      await modal(el).updateComplete;
      const dialog = modal(el).shadowRoot!.querySelector("dialog")!;
      const closedHeight = dialog.getBoundingClientRect().height;
      const field = chooser(el);
      const panel = field.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      const trigger = field.shadowRoot!.querySelector("button")!;
      field.show();
      await field.updateComplete;

      expect(panel.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        trigger.getBoundingClientRect().bottom,
      );
      expect(panel.clientHeight).toBe(panel.scrollHeight);
      expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        action(el, "save").getBoundingClientRect().top,
      );

      field.hide();
      await expect.poll(() => dialog.getBoundingClientRect().height).toBe(closedHeight);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  },
);

it("saves only the chosen colour and only after Save", async () => {
  const el = await colorForm();
  const sent = listen(el);
  await choose(el, "blue");
  expect(sent).toEqual([]);
  action(el, "save").click();
  expect(sent).toEqual([{ color: "blue" }]);
});

it("offers the parent's colour both as Inherit and as a fixed colour", async () => {
  const el = await colorForm({ color: "blue", inheritedColor: "red" });
  const sent = listen(el);
  await choose(el, "red");
  action(el, "save").click();
  await choose(el, "");
  const field = chooser(el);
  expect(field.shadowRoot!.querySelector(".value")!.textContent).toContain(t("inherit.suffix"));
  action(el, "save").click();
  expect(sent).toEqual([{ color: "red" }, { color: null }]);
});

it("names the other categories that use a colour in the spoken choice", async () => {
  const previous = currentLocale();
  setLocale("en");
  try {
    const el = await colorForm({
      users: [
        { name: "Drinks", colour: "red" },
        { name: "Food", colour: "red" },
      ],
    });
    const field = chooser(el);
    field.show();
    const red = field.shadowRoot!.querySelector('[role="radio"][data-value="red"]')!;
    expect(red.getAttribute("aria-label")).toBe("Red, used by Drinks, Food");
  } finally {
    setLocale(previous);
  }
});

it("sends a cancel, and no colour, on Cancel and on Esc", async () => {
  const el = await colorForm();
  const sent = listen(el);
  action(el, "cancel").click();
  await vi.waitFor(() => expect(sent).toEqual(["cancel"]));
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  chooser(el).focus();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(sent).toEqual(["cancel", "cancel"]));
});

it("sends nothing, and cannot be dismissed, while a colour is saving", async () => {
  const el = await colorForm({ busy: true });
  const sent = listen(el);
  expect(chooser(el).disabled).toBe(true);
  action(el, "save").click();
  action(el, "cancel").click();
  modal(el).shadowRoot!.querySelector<HTMLElement>(".body")!.focus();
  await userEvent.keyboard("{Escape}");
  await closeReportsDelivered();
  expect(sent).toEqual([]);
  expect(modal(el).shadowRoot!.querySelector("dialog")!.open).toBe(true);
});

it("shows a refused colour under the chooser, focused, and anything else in the footer above Cancel", async () => {
  const el = await colorForm({ errors: { color: t("editor.field_rejected") } });
  expect(colorError(el)).toBe(t("editor.field_rejected"));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.activeElement?.getAttribute("name")).toBe("category-color"),
  );
  expect(await bottomOf(el)).toBe(t("form.fix_fields"));
  el.errors = { _form: codeMessage("server.internal") };
  await el.updateComplete;
  expect(colorError(el)).toBe("");
  await expectMessageAboveButtons(
    modal(el),
    el.shadowRoot!.querySelector('[data-test="cancel"]')!,
    codeMessage("server.internal"),
  );
});

it("keeps showing the colour that was chosen while it saves and once it is refused", async () => {
  const el = await colorForm();
  await choose(el, "blue");
  el.busy = true;
  await el.updateComplete;
  expect(chooser(el).value).toBe("blue");
  el.busy = false;
  el.errors = { color: t("editor.field_rejected") };
  await el.updateComplete;
  expect(chooser(el).value).toBe("blue");
});

it("opens again holding the colour it is given", async () => {
  const el = await colorForm();
  el.open = false;
  await el.updateComplete;
  el.heading = "Colour of Food";
  el.color = null;
  el.open = true;
  await el.updateComplete;
  expect(modal(el).heading).toBe("Colour of Food");
  expect(chooser(el).value).toBe("");
});

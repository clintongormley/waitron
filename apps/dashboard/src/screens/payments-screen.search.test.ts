import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed } from "../widgets/test-helpers.js";
import {
  reader,
  mountReaderApp,
  readerScreen,
  readyReaderEditor,
} from "../testing/reader-settings-fixture.js";
import { deep } from "../testing/department-receipt-app-fixture.js";
import * as editor from "./payments-screen.js";
// The readers table draws phone rows at 48 rem wide or less; the browser opens narrower than that.
beforeEach(() => page.viewport(1280, 900));
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});
it.each(["en-GB", "es-ES"])(
  "Edit opens with one history entry, shows the declared fields in %s and restores menu focus",
  async (locale) => {
    expect(editor).toHaveProperty("readerSettingFields");
    const { app } = await mountReaderApp({ locale });
    const screen = readerScreen(app);
    await expect.poll(() => deep(screen.shadowRoot!, "[data-test=edit-r1]")).toBeTruthy();
    const edit = deep(screen.shadowRoot!, "[data-test=edit-r1]") as HTMLElement;
    expect(edit.getAttribute("href")).toBe("/payments/reader/r1");
    expect(edit.textContent?.trim()).toBe(t("action.edit_dialog"));
    const menu = edit.closest("wt-row-actions")!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    await userEvent.click(trigger);
    await menu.updateComplete;
    expect(menu.align).toBe("end");
    const push = vi.spyOn(history, "pushState");
    await userEvent.click(edit);
    const modal = await readyReaderEditor(app);
    const actual = [...modal.querySelectorAll<HTMLElement & { label: string }>("[name]")].map(
      (field) => [field.getAttribute("name"), field.label] as const,
    );
    const declared = editor.readerSettingFields.map(
      (field) => [field.name, t(field.labelKey)] as const,
    );
    expect(new Map(declared)).toEqual(new Map(actual));
    expect(declared).toHaveLength(new Map(declared).size);
    expect(location.pathname).toBe("/payments/reader/r1");
    expect(push).toHaveBeenCalledTimes(1);
    const closed = dialogClosed(modal);
    await userEvent.click(modal.querySelector<HTMLElement>("[data-test=close-reader-editor]")!);
    await closed;
    await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
  },
);
it("opens the draggable reader row link and returns focus on Back", async () => {
  const { app } = await mountReaderApp();
  const screen = readerScreen(app);
  const table = () => screen.shadowRoot!.querySelector("wt-data-table")?.shadowRoot;
  const links = () => [
    ...(table()?.querySelectorAll<HTMLAnchorElement>(
      'tbody a[href]:not([aria-hidden="true"]):not(wt-row-actions *)',
    ) ?? []),
  ];
  await expect
    .poll(() => links().map((link) => [link.pathname, link.getAttribute("aria-label")]))
    .toEqual([["/payments/reader/r1", `${t("action.edit")}: Counter`]]);
  const link = links()[0]!;
  const push = vi.spyOn(history, "pushState");
  expect(link.draggable).toBe(true);
  await userEvent.click(link, { position: { x: 8, y: 12 } });
  const modal = await readyReaderEditor(app);
  expect(location.pathname).toBe("/payments/reader/r1");
  expect(push).toHaveBeenCalledTimes(1);

  const name = modal.querySelector("[name=reader-name]")!;
  name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Draft" } }));
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  history.back();
  await expect.poll(() => question.open).toBe(true);
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
  await expect.poll(() => question.open).toBe(false);
  expect(location.pathname).toBe("/payments/reader/r1");
  expect(name).toHaveProperty("value", "Draft");

  history.back();
  await expect.poll(() => question.open).toBe(true);
  await userEvent.click(question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await expect.poll(() => screen.shadowRoot!.querySelector("[data-test=reader-editor]")).toBeNull();
  await expect.poll(() => table()?.activeElement).toBe(link);
  expect(location.pathname).toBe("/payments");

  history.forward();
  const reopened = await readyReaderEditor(app);
  expect(reopened.querySelector("[name=reader-name]")).toHaveProperty("value", "Counter");
  expect(location.pathname).toBe("/payments/reader/r1");
});

async function forwardWithFailedRead(suffix: string) {
  let failing = false;
  const { app, api } = await mountReaderApp({
    readers: [reader, { ...reader, id: "r2", name: "Garden" }],
    respond: (path) =>
      failing && path === "/management-api/payments/readers"
        ? Promise.resolve(
            new Response(JSON.stringify({ code: "connection.failed" }), { status: 503 }),
          )
        : undefined,
  });
  const screen = readerScreen(app);
  const link = () =>
    screen
      .shadowRoot!.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLElement>("tbody a.row-activate");
  await expect.poll(link).toBeTruthy();
  if (suffix) {
    (deep(screen.shadowRoot!, "[data-test=details-r1]") as HTMLElement).click();
    await expect
      .poll(() => screen.shadowRoot!.querySelector("dashboard-reader-details-dialog"))
      .toBeTruthy();
  } else {
    await userEvent.click(link()!, { position: { x: 8, y: 12 } });
    await readyReaderEditor(app);
  }
  expect(location.pathname).toBe("/payments/reader/r1" + suffix);

  history.back();
  await expect.poll(() => location.pathname).toBe("/payments");
  failing = true;
  api.liveData.invalidate([{ type: "card_readers", id: "r1" }]);
  await expect
    .poll(() =>
      screen
        .shadowRoot!.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector("[data-first-read-failed] [role=alert]"),
    )
    .toBeTruthy();
  history.forward();
  await expect.poll(() => location.pathname).toBe("/payments/reader/r1" + suffix);
  expect(screen.shadowRoot!.querySelector("dashboard-reader-details-dialog")).toBeNull();
  expect(screen.shadowRoot!.querySelector("[data-test=reader-editor]")).toBeNull();

  return {
    app,
    screen,
    link,
    recover() {
      failing = false;
      api.liveData.invalidate([{ type: "card_readers", id: "r1" }]);
    },
  };
}

it("keeps only the addressed reader window open when Back and Forward switch readers", async () => {
  const { app, screen, recover } = await forwardWithFailedRead("/editor/details");
  const other = deep(
    screen.shadowRoot!,
    'tbody a.row-activate[href="/payments/reader/r2"]',
  ) as HTMLElement;
  other.focus();
  await userEvent.keyboard("{Enter}");
  const modal = await readyReaderEditor(app);
  expect(modal.querySelector("[name=reader-name]")).toHaveProperty("value", "Garden");
  recover();
  history.back();
  const details = () => screen.shadowRoot!.querySelector("dashboard-reader-details-dialog");
  await expect.poll(() => details()?.name).toBe("Counter");
  expect(screen.shadowRoot!.querySelector("[data-test=reader-editor]")).toBeNull();
  await expect.poll(() => screen.shadowRoot!.activeElement).toBe(details());
  history.forward();
  const reopened = await readyReaderEditor(app);
  await expect.poll(() => screen.shadowRoot!.activeElement).toBe(reopened);
  expect(details()).toBeNull();
});

it.each(["", "/editor/details"])(
  "opens the displayed row for Edit when Forward waits for a failed read at r1%s",
  async (suffix) => {
    const { app, link } = await forwardWithFailedRead(suffix);
    const push = vi.spyOn(history, "pushState");
    link()!.focus();
    await userEvent.keyboard("{Enter}");
    const modal = await readyReaderEditor(app);
    expect(location.pathname).toBe("/payments/reader/r1");
    expect(push).not.toHaveBeenCalled();
    const closed = dialogClosed(modal);
    await userEvent.click(modal.querySelector<HTMLElement>("[data-test=close-reader-editor]")!);
    await closed;
    await expect.poll(() => location.pathname).toBe("/payments");
  },
);

it("linked reader follows history/remount and close/unknown cleanup", async () => {
  const { app } = await mountReaderApp();
  const push = vi.spyOn(history, "pushState");
  await navigationGuardFor(window)!.write(
    new URL("/payments/reader/r1", location.origin).href,
    false,
  );
  await readyReaderEditor(app);
  expect(push).toHaveBeenCalled();
  history.back();
  await expect
    .poll(() => readerScreen(app).shadowRoot!.querySelector("[data-test=reader-editor]"))
    .toBeNull();
  history.forward();
  await readyReaderEditor(app);
  const screen = readerScreen(app);
  const parent = screen.parentElement!;
  screen.remove();
  parent.append(screen);
  const modal = await readyReaderEditor(app);
  const closed = dialogClosed(modal);
  await userEvent.click(modal.querySelector<HTMLElement>("[data-test=close-reader-editor]")!);
  await closed;
  await expect.poll(() => location.pathname).toBe("/payments");
  expect(screen.shadowRoot!.activeElement).toBe(screen.shadowRoot!.querySelector("h1"));
  await navigationGuardFor(window)!.write(
    new URL("/payments/reader/missing/editor/details", location.origin).href,
    false,
  );
  await expect.poll(() => location.pathname).toBe("/payments");
  expect(screen.shadowRoot!.querySelector("[data-test=reader-editor]")).toBeNull();
  const refusal = () =>
    screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      'wt-banner[variant="floating-dismissible"]',
    );
  await expect.poll(() => refusal()?.message).toBe("This card reader is no longer available.");
  expect(refusal()!.closest("wt-data-table")).toBeTruthy();
  refusal()!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await expect.poll(refusal).toBeNull();
});
it("floats the missing reader refusal over the connect-provider card", async () => {
  const { app } = await mountReaderApp({
    path: "/payments/reader/missing",
    readers: [],
    respond: (path) =>
      path === "/management-api/payments/providers"
        ? Promise.resolve(Response.json([]))
        : undefined,
  });
  const root = readerScreen(app).shadowRoot!;
  const refusal = () => root.querySelector('wt-banner[variant="floating-dismissible"]');
  const heading = () => root.querySelector("#card-provider-needed-title");
  await expect.poll(heading).toBeTruthy();
  await expect.poll(refusal).toBeTruthy();
  expect(getComputedStyle(refusal()!).position).toBe("absolute");
});

it.each(["edit", "add"])(
  "dismisses a saved reader refusal when staff choose %s",
  async (action) => {
    const { app } = await mountReaderApp({ path: "/payments/reader/missing" });
    const root = readerScreen(app).shadowRoot!;
    const refusal = () => root.querySelector('wt-banner[variant="floating-dismissible"]');
    await expect.poll(refusal).toBeTruthy();
    const control = () =>
      action === "edit"
        ? deep(root, '[data-test="edit-r1"]')
        : deep(root, '[data-test="add-reader"]');
    await expect.poll(control).toBeTruthy();
    (control() as HTMLElement).click();
    await expect.poll(refusal).toBeNull();
  },
);

it("live reads retain the linked draft and disappearance clears its address", async () => {
  let rows = [reader];
  const { app, api } = await mountReaderApp({
    path: "/payments/reader/r1",
    respond: (path) =>
      path === "/management-api/payments/readers"
        ? Promise.resolve(new Response(JSON.stringify(rows)))
        : undefined,
  });
  const modal = await readyReaderEditor(app);
  modal
    .querySelector("[name=reader-name]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Draft" } }));
  rows = [{ ...reader, name: "Saved" }];
  api.liveData.invalidate([{ type: "card_readers", id: "r1" }]);
  await expect
    .poll(() => deep(readerScreen(app).shadowRoot!, "wt-data-table")?.shadowRoot?.textContent)
    .toContain("Saved");
  expect(modal.querySelector("[name=reader-name]")).toHaveProperty("value", "Draft");
  rows = [];
  api.liveData.invalidate([{ type: "card_readers", id: "r1" }]);
  await expect
    .poll(() => readerScreen(app).shadowRoot!.querySelector("[data-test=reader-editor]"))
    .toBeNull();
  expect(location.pathname).toBe("/payments");
  expect(
    readerScreen(app).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      "[slot=row-refusal] wt-banner",
    )?.message,
  ).toBe(codeMessage("reader.not_found"));
});

it.each(["Close", "Escape"])(
  "opens a copied Details address and returns to the readers view on %s",
  async (action) => {
    const path = "/payments/view/readers/reader/r%2F%2B/editor/details";
    const { app } = await mountReaderApp({ path, readers: [{ ...reader, id: "r/+" }] });
    const screen = readerScreen(app);
    const root = screen.shadowRoot!;
    const details = () => root.querySelector("dashboard-reader-details-dialog");
    await expect.poll(() => details()?.name).toBe("Counter");
    const parent = screen.parentElement!;
    screen.remove();
    parent.append(screen);
    await expect.poll(() => details()?.name).toBe("Counter");
    expect(location.pathname).toBe(path);
    expect(root.querySelector("[data-test=reader-editor]")).toBeNull();
    const closed = new Promise<void>((resolve) =>
      screen.addEventListener("reader-details-close", () => resolve(), { once: true }),
    );
    if (action === "Escape") await userEvent.keyboard("{Escape}");
    else
      await userEvent.click(
        details()!.shadowRoot!.querySelector<HTMLElement>("[data-test=reader-details-close]")!,
      );
    await closed;
    await expect.poll(() => location.pathname).toBe("/payments/view/readers");
    expect(details()).toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
  },
);

it("links to Details from the reader menu and restores menu focus on Back", async () => {
  const { app } = await mountReaderApp();
  const root = readerScreen(app).shadowRoot!;
  const link = () => deep(root, "a[data-test=details-r1]") as HTMLAnchorElement;
  await expect.poll(link).toBeTruthy();
  expect(link().getAttribute("href")).toBe("/payments/reader/r1/editor/details");
  expect(link().textContent?.trim()).toBe(t("payments.details"));
  const menu = link().closest("wt-row-actions")!;
  const trigger = menu.shadowRoot!.querySelector("button")!;
  await userEvent.click(trigger);
  await userEvent.click(link());
  const details = () => root.querySelector("dashboard-reader-details-dialog");
  await expect.poll(() => details()?.name).toBe("Counter");
  expect(location.pathname).toBe("/payments/reader/r1/editor/details");
  history.back();
  await expect.poll(details).toBeNull();
  await expect.poll(() => menu.shadowRoot!.activeElement).toBe(trigger);
});

it("clears the Details address when the reader disappears", async () => {
  let rows = [reader];
  const { app, api } = await mountReaderApp({
    path: "/payments/reader/r1/editor/details",
    respond: (path) =>
      path === "/management-api/payments/readers"
        ? Promise.resolve(Response.json(rows))
        : undefined,
  });
  const root = readerScreen(app).shadowRoot!;
  const details = () => root.querySelector("dashboard-reader-details-dialog");
  await expect.poll(details).toBeTruthy();
  rows = [];
  api.liveData.invalidate([{ type: "card_readers", id: "r1" }]);
  await expect.poll(details).toBeNull();
  expect(location.pathname).toBe("/payments");
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-banner"]>("[slot=row-refusal] wt-banner")?.message,
  ).toBe(codeMessage("reader.not_found"));
});

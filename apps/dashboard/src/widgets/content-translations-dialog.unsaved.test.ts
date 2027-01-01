import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { ContentSuggestionView, DashboardApi } from "../api/client.js";
import type {
  TranslationItemPage,
  TranslationCellRef,
  TranslationCell,
  TranslationQuery,
} from "@waitron/menu/src/content-translation-types.js";
import { fill, t, setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
} from "./test-helpers.js";
import "./content-translations-dialog.js";

const config = { defaultLanguage: "en", languages: ["en", "es"] };
const savedCell = (id = "dish", language = "es", text: string | null = null): TranslationCell => ({
  kind: "product",
  id,
  language,
  field: "name",
  owners: { kind: "product", parentId: null },
  text,
  inheritedText: null,
  effectiveText: text,
  defaultText: "Customer soup",
  inheritedDefaultText: null,
  effectiveDefaultText: "Customer soup",
  expected: "baseline",
  staffText: "STAFF Soup",
  eligible: true,
  unavailableReason: null,
});
const result: TranslationItemPage = {
  config,
  required: [],
  configuration: "suggestion-config",
  next: null,
  total: 1,
  rows: [
    {
      kind: "product",
      id: "dish",
      name: "STAFF Soup",
      owners: { kind: "product", parentId: null },
      cells: [savedCell()],
    },
  ],
};
const readCells = async (refs: readonly TranslationCellRef[]) => ({
  config,
  required: [],
  configuration: "suggestion-config",
  cells: refs.map((ref) => savedCell(ref.id, ref.language)),
});
const save = async (batch: { edits: { id: string; language: string; text: string | null }[] }) => ({
  saved: batch.edits.map((edit) => savedCell(edit.id, edit.language, edit.text)),
});
class TranslationLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api = {
    getContentSuggestions: vi.fn(async () => ({
      config,
      required: [],
      configuration: "suggestion-config",
      run: null,
      suggestions: [],
      next: null,
      service: "not_connected" as const,
      cloudOrigin: null,
    })),
    getContentTranslationTargets: vi.fn().mockResolvedValue(result),
    getContentTranslationCells: vi.fn(readCells),
    saveContentTranslations: vi.fn(save),
  } as unknown as DashboardApi;
  reviewNames = false;
  open = true;
  closed = 0;
  override render() {
    return html`<dashboard-content-translations-dialog
        .reviewNames=${this.reviewNames}
        .api=${this.api}
        .config=${config}
        language="es"
        .open=${this.open}
        @translations-closed=${() => {
          this.closed++;
          this.open = false;
          this.requestUpdate();
        }}
      ></dashboard-content-translations-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("translation-leave-test-app", TranslationLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});
async function mount() {
  const { el: app } = await mountWidget<TranslationLeaveApp>("translation-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("dashboard-content-translations-dialog")!;
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[data-test=loading]")).toBeNull());
  await vi.waitFor(() =>
    expect(
      form
        .shadowRoot!.querySelector("dashboard-content-translation-window")
        ?.shadowRoot?.querySelector("wt-input"),
    ).toBeTruthy(),
  );
  await form.updateComplete;
  await form.shadowRoot!.querySelector("dashboard-content-translation-window")!.updateComplete;
  return { app, form };
}
const field = (form: HTMLElement, id = "dish") =>
  form
    .shadowRoot!.querySelector("dashboard-content-translation-window")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      `[name=translation-product-${id}-es-name]`,
    )!;
async function edit(
  form: HTMLElementTagNameMap["dashboard-content-translations-dialog"],
  value: string,
) {
  const input = field(form);
  await input.updateComplete;
  await userEvent.fill(input.shadowRoot!.querySelector("input")!, value);
  await form.updateComplete;
  await form.shadowRoot!.querySelector("dashboard-content-translation-window")!.updateComplete;
}
async function question(app: TranslationLeaveApp) {
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(warning.open).toBe(true));
  await warning.updateComplete;
  return warning;
}
for (const route of ["close", "escape"] as const) {
  it(`translation ${route} retains the draft through Keep and closes once after Discard`, async () => {
    const { app, form } = await mount();
    await edit(form, "Soup special");
    expect(app.leave.coordinator.isDirty()).toBe(true);
    if (route === "close")
      form.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
    else await userEvent.keyboard("{Escape}");
    const warning = await question(app);
    expect(app.closed).toBe(0);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await vi.waitFor(() => expect(warning.open).toBe(false));
    await closeReportsDelivered();
    expect(field(form).value).toBe("Soup special");
    expect(form.open).toBe(true);
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
    await question(app);
    const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await closed;
    await vi.waitFor(() => expect(app.closed).toBe(1));
    await closeReportsDelivered();
    expect(app.closed).toBe(1);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  });
}
it("translation edit/revert compares normalized values and removes the unload warning", async () => {
  const { app, form } = await mount();
  await edit(form, "Soup");
  const changed = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(changed);
  expect(changed.defaultPrevented).toBe(true);
  await edit(form, "  ");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  const reverted = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(reverted);
  expect(reverted.defaultPrevented).toBe(false);
  const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(app.closed).toBe(1));
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
});
it("translation success commits before its saved event and closes the native modal", async () => {
  const { app, form } = await mount();
  await edit(form, "Soup");
  const outcomes: boolean[] = [];
  form.addEventListener("translations-saved", () => outcomes.push(app.leave.coordinator.isDirty()));
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(outcomes).toEqual([false]));
  expect(form.open).toBe(false);
  await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  expect(
    form.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!.open,
  ).toBe(false);
});

it("registers a dirty draft even when disconnected before its edit redraw and reconnects with its original token", async () => {
  const { app, form } = await mount();
  const control = field(form);
  control.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "New soup" },
      bubbles: true,
      composed: true,
    }),
  );
  form.remove();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  app.shadowRoot!.prepend(form);
  await form.updateComplete;
  await vi.waitFor(() => expect(app.leave.coordinator.isDirty()).toBe(true));
  expect(field(form).value).toBe("New soup");
  const warning = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(warning);
  expect(warning.defaultPrevented).toBe(true);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  const questionEl = await question(app);
  questionEl.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(questionEl.open).toBe(false));
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(form.open).toBe(false));
  expect(app.api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [
      {
        kind: "product",
        id: "dish",
        language: "es",
        field: "name",
        expected: "baseline",
        text: "New soup",
      },
    ],
  });
});
it.each(["navigation", "locale", "signout"] as const)(
  "registers translation drafts for the application %s leave gate",
  async (reason) => {
    const { app, form } = await mount();
    await edit(form, "New soup");
    const proceed = vi.fn();
    const leave = () =>
      app.leave.coordinator.request({
        scopes: "all",
        reason: reason === "locale" ? "navigation" : reason,
        proceed,
      });
    const kept = leave();
    const warning = await question(app);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    expect(await kept).toBe("kept");
    expect(proceed).not.toHaveBeenCalled();
    expect(field(form).value).toBe("New soup");
    const discarded = leave();
    await question(app);
    warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    expect(await discarded).toBe("proceeded");
    expect(proceed).toHaveBeenCalledOnce();
    await form.updateComplete;
    expect(field(form).value).toBe("");
    expect(app.leave.coordinator.isDirty()).toBe(false);
  },
);
it("native close asks about changes and security reset cancels the pending choice", async () => {
  const { app, form } = await mount();
  await edit(form, "New soup");
  const modal = form.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  modal
    .shadowRoot!.querySelector("dialog")!
    .dispatchEvent(new Event("cancel", { cancelable: true }));
  await question(app);
  expect(app.closed).toBe(0);
  app.leave.forceReset();
  form.remove();
  await vi.waitFor(() =>
    expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false),
  );
  expect(app.closed).toBe(0);
});
it("a product editor link asks about the draft before emitting navigation", async () => {
  const { app, form } = await mount();
  await edit(form, "New soup");
  const opened = vi.fn();
  form.addEventListener("wt-edit-product", opened);
  expect(field(form).closest("section")!.querySelector("a")).not.toBeNull();
  field(form)
    .closest("section")!
    .querySelector<HTMLAnchorElement>("a")!
    .dispatchEvent(
      new MouseEvent("click", { button: 0, bubbles: true, composed: true, cancelable: true }),
    );
  const warning = await question(app);
  expect(opened).not.toHaveBeenCalled();
  warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(warning.open).toBe(false));
  await closeReportsDelivered();
  expect(opened).not.toHaveBeenCalled();
  expect(field(form).closest("section")!.querySelector("a")).not.toBeNull();
  field(form)
    .closest("section")!
    .querySelector<HTMLAnchorElement>("a")!
    .dispatchEvent(
      new MouseEvent("click", { button: 0, bubbles: true, composed: true, cancelable: true }),
    );
  await question(app);
  warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
const soup = (id: string, itemId: string, text: string): ContentSuggestionView => ({
  id,
  kind: "product",
  itemId,
  item: { name: itemId },
  language: "es",
  text,
  placeholder: false,
  fix: null,
  offered: true,
  stale: false,
  cell: { kind: "product", id: itemId, language: "es", field: "name" },
  expected: "baseline",
});
function suggestionApi(page: TranslationItemPage, suggestions: ContentSuggestionView[]) {
  return {
    getContentTranslationTargets: vi.fn(async (query: TranslationQuery) => ({
      ...page,
      rows:
        "targets" in query
          ? page.rows.filter((row) => query.targets.some((ref) => ref.id === row.id))
          : page.rows.slice(0, 50),
      next: null,
    })),
    getContentTranslationCells: vi.fn(readCells),
    getContentSuggestions: vi.fn(async (query: { after?: string } = {}) => ({
      config,
      required: [],
      configuration: "suggestion-config",
      run: null,
      suggestions: suggestions.slice(query.after ? 100 : 0, query.after ? 200 : 100),
      next: !query.after && suggestions.length > 100 ? "product:dish-99" : null,
      service: "on" as const,
      cloudOrigin: null,
    })),
    saveContentTranslations: vi.fn(save),
    discardContentSuggestion: vi.fn(),
    startContentSuggestions: vi.fn(async () => ({ run: null })),
  } as unknown as DashboardApi;
}
async function mountWith(api: DashboardApi, reviewNames = false) {
  const { el: app } = await mountWidget<TranslationLeaveApp>("translation-leave-test-app", {
    api,
    reviewNames,
  });
  const form = app.shadowRoot!.querySelector("dashboard-content-translations-dialog")!;
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[data-test=loading]")).toBeNull());
  await vi.waitFor(() =>
    expect(
      form
        .shadowRoot!.querySelector("dashboard-content-translation-window")
        ?.shadowRoot?.querySelector("wt-input"),
    ).toBeTruthy(),
  );
  await form.updateComplete;
  await form.shadowRoot!.querySelector("dashboard-content-translation-window")!.updateComplete;
  return { app, form };
}
async function closeUnasked(
  app: TranslationLeaveApp,
  form: HTMLElementTagNameMap["dashboard-content-translations-dialog"],
) {
  const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(app.closed).toBe(1));
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
}
it("closes with only untouched suggestions without asking or warning on unload", async () => {
  const { app, form } = await mountWith(
    suggestionApi(result, [soup("s1", "dish", "CLIENT-es Soup of the day")]),
  );
  expect(field(form).value).toBe("CLIENT-es Soup of the day");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
  await closeUnasked(app, form);
});
it("a person's edit of a suggested name still asks, and discarding the edit brings the suggestion back", async () => {
  const { app, form } = await mountWith(
    suggestionApi(result, [soup("s1", "dish", "CLIENT-es Soup of the day")]),
  );
  await edit(form, "House soup");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  const proceed = vi.fn();
  const discarded = app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed });
  const warning = await question(app);
  warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  expect(await discarded).toBe("proceeded");
  await form.updateComplete;
  await form.shadowRoot!.querySelector("dashboard-content-translation-window")!.updateComplete;
  expect(field(form).value).toBe("CLIENT-es Soup of the day");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it("saving untouched suggestions leaves nothing unsaved when the saved event arrives", async () => {
  const api = suggestionApi(result, [soup("s1", "dish", "CLIENT-es Soup of the day")]);
  const { app, form } = await mountWith(api);
  const outcomes: boolean[] = [];
  form.addEventListener("translations-saved", () => outcomes.push(app.leave.coordinator.isDirty()));
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(outcomes).toEqual([false]));
  expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [
      {
        kind: "product",
        id: "dish",
        language: "es",
        field: "name",
        expected: "baseline",
        text: "CLIENT-es Soup of the day",
      },
    ],
  });
});

it("fills at most 100 of 150 suggestions and closes without asking", async () => {
  const rows = Array.from({ length: 150 }, (_, n) => ({
    ...result.rows[0]!,
    id: `dish-${n}`,
    name: `STAFF Soup ${n}`,
    cells: [savedCell(`dish-${n}`)],
  }));
  const { app, form } = await mountWith(
    suggestionApi(
      { ...result, rows },
      rows.map((row, n) => soup(`s${n}`, row.id, `CLIENT-es Soup ${n}`)),
    ),
  );
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=next-suggestions]")!.click();
  await vi.waitFor(() =>
    expect(form.shadowRoot!.querySelector("[data-test=suggestion-capacity]")).not.toBeNull(),
  );
  expect(
    form.shadowRoot!.querySelector("[data-test=suggestion-capacity]")!.textContent!.trim(),
  ).toBe(fill("suggestions.capacity", { shown: "100" }));
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await closeUnasked(app, form);
});

it("leaves both names of a dish blank when only one more suggestion fits", async () => {
  const both = ["en", "es"].map((language) => savedCell("dish", language));
  const rows = [
    { ...result.rows[0]!, cells: both },
    ...Array.from({ length: 99 }, (_, n) => ({
      ...result.rows[0]!,
      id: `dish-${n}`,
      cells: [savedCell(`dish-${n}`)],
    })),
  ];
  const first = rows.slice(1).map((row, n) => soup(`s${n}`, row.id, `CLIENT-es Soup ${n}`));
  const second = both.map(({ language }) => ({
    ...soup(`dish-${language}`, "dish", `CLIENT-${language} Soup`),
    language,
    cell: { kind: "product" as const, id: "dish", language, field: "name" as const },
  }));
  const api = suggestionApi({ ...result, rows }, []);
  const empty = await api.getContentSuggestions();
  vi.mocked(api.getContentSuggestions).mockImplementation(async (query = {}) =>
    query.after
      ? { ...empty, suggestions: second }
      : { ...empty, suggestions: first, next: "product:dish-98" },
  );
  const { app, form } = await mountWith(api);
  expect(form.shadowRoot!.querySelector("[data-test=suggestion-capacity]")).toBeNull();
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=next-suggestions]")!.click();
  await vi.waitFor(() =>
    expect(
      form.shadowRoot!.querySelector("[data-test=suggestion-capacity]")?.textContent?.trim(),
    ).toBe(fill("suggestions.capacity", { shown: "99" })),
  );
  const names = ["en", "es"].map((language) =>
    form
      .shadowRoot!.querySelector("dashboard-content-translation-window")!
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `[name=translation-product-dish-${language}-name]`,
      ),
  );
  expect(names.map((input) => input?.value)).toEqual(["", ""]);
  expect(form["reader"]!.drafts.waitingCount).toBe(2);
  await closeUnasked(app, form);
});

function reviewApi() {
  const rows = ["dish", "cake"].map((id) => ({ ...result.rows[0]!, id, cells: [savedCell(id)] }));
  const api = suggestionApi({ ...result, rows }, [
    soup("a", "dish", "Soup"),
    soup("b", "cake", "Cake"),
  ]);
  api.getContentTranslationReferences = async () => rows.map(({ kind, id }) => ({ kind, id }));
  return api;
}

it("reviews one item, prompts only for typing, and saves only on Save and next", async () => {
  await page.viewport(1280, 900);
  setLocale("en-GB");
  const api = reviewApi();
  const { app, form } = await mountWith(api, true);
  const root = form.shadowRoot!;
  const button = (name: string) =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`)!;
  const current = () =>
    root.querySelector("dashboard-content-translation-window")!.rows.map(({ id }) => id);
  expect(root.querySelector("wt-modal")!.height).toBe("medium");
  expect(current()).toEqual(["dish"]);
  expect(button("previous").disabled).toBe(true);
  expect(field(form).value).toBe("Soup");
  await edit(form, "My soup");
  await userEvent.keyboard("{Enter}");
  button("skip").click();
  const warning = await question(app);
  warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(warning.open).toBe(false));
  expect(field(form).value).toBe("My soup");
  field(form).querySelector("wt-icon-button")!.click();
  await vi.waitFor(() => expect(field(form).value).toBe(""));
  expect(app.leave.coordinator.isDirty()).toBe(false);
  button("skip").click();
  await vi.waitFor(() => expect(current()).toEqual(["cake"]));
  button("previous").click();
  await vi.waitFor(() => expect(field(form)?.value).toBe("Soup"));
  expect(
    root.querySelector("dashboard-content-translation-window")!.shadowRoot!.activeElement?.tagName,
  ).toBe("A");
  expect(api.saveContentTranslations).not.toHaveBeenCalled();
  expect(button("save").textContent?.trim()).toBe("Save and next");
  button("save").click();
  await vi.waitFor(() => expect(current()).toEqual(["cake"]));
  expect(api.saveContentTranslations).toHaveBeenCalledWith({
    edits: [expect.objectContaining({ id: "dish", text: "Soup" })],
  });
  button("save").click();
  await vi.waitFor(() => expect(root.textContent).toContain("Nothing left to review"));
  expect(root.querySelector("wt-combobox")).toBeNull();
  expect(api.saveContentTranslations).toHaveBeenCalledTimes(2);
  await closeUnasked(app, form);
});

it("retries the next read without resending the saved name", async () => {
  const api = reviewApi();
  const { form } = await mountWith(api, true);
  const root = form.shadowRoot!;
  vi.mocked(api.getContentTranslationTargets).mockRejectedValueOnce({ code: "connection.failed" });
  const saving = root.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=save]",
  )!;
  saving.click();
  await form.updateComplete;
  expect.soft(saving.loading).toBe(true);
  await vi.waitFor(() => expect(root.querySelector("[data-test=read-error]")).toBeTruthy());
  expect(root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=skip]")!.disabled).toBe(
    true,
  );
  root.querySelector<HTMLElement>("[data-test=read-error] wt-button")!.click();
  await vi.waitFor(() =>
    expect(root.querySelector("dashboard-content-translation-window")?.rows[0]?.id).toBe("cake"),
  );
  expect(api.saveContentTranslations).toHaveBeenCalledOnce();
});

it.each(["connection.failed", "content.translation_stale"])(
  "reads the submitted item again after %s before choosing between edits",
  async (code) => {
    const api = suggestionApi(result, [soup("a", "dish", "Soup")]);
    api.getContentTranslationReferences = async () => [{ kind: "product", id: "dish" }];
    vi.mocked(api.getContentTranslationCells).mockResolvedValueOnce({
      ...result,
      cells: [{ ...savedCell("dish", "es", "Other name"), expected: "other" }],
    });
    vi.mocked(api.saveContentTranslations).mockRejectedValueOnce({
      code,
      params: { kind: "product", id: "dish", language: "es", field: "name" },
    });
    const { form } = await mountWith(api, true);
    const root = form.shadowRoot!;
    root.querySelector<HTMLElement>("wt-button[data-test=save]")!.click();
    if (code === "connection.failed") {
      await vi.waitFor(() => expect(root.querySelector("[data-test=review-batch]")).toBeTruthy());
      root.querySelector<HTMLElement>("[data-test=review-batch]")!.click();
    }
    await vi.waitFor(() =>
      expect(root.querySelector("[data-review]")?.textContent).toContain("Other name"),
    );
    expect(api.saveContentTranslations).toHaveBeenCalledOnce();
  },
);

it("filters Review without hiding the main language or losing a kept edit", async () => {
  setLocale("en-GB");
  const api = reviewApi();
  api.getContentTranslationReferences = async ({ languages }) =>
    languages.includes("es") ? [{ kind: "product", id: "dish" }] : [];
  const { app, form } = await mountWith(api, true);
  const root = form.shadowRoot!;
  const picker = () => root.querySelector("wt-combobox")!;
  const toggle = async () => {
    const list = picker().shadowRoot!;
    if (!list.querySelector(":popover-open")) list.querySelector<HTMLElement>(".trigger")!.click();
    await vi.waitFor(() => expect(list.querySelector("[role=option]")).toBeTruthy());
    list.querySelector<HTMLElement>("[role=option]")!.click();
  };
  expect(picker()?.label).toBe("Languages");
  expect(picker().options.map((option) => option.value)).toEqual(["es"]);
  expect(picker().shadowRoot!.querySelector("[part=value]")?.textContent?.trim()).toBe("All");
  await edit(form, "My soup");
  await toggle();
  const warning = await question(app);
  warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(warning.open).toBe(false));
  expect(picker().values).toEqual(["es"]);
  expect(field(form).value).toBe("My soup");
  await toggle();
  (await question(app)).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await vi.waitFor(() => expect(root.textContent).toContain("Nothing left to review"));
  expect(picker().shadowRoot!.querySelector("[part=value]")?.textContent?.trim()).toBe("None");
  await toggle();
  await vi.waitFor(() => expect(field(form)?.value).toBe("Soup"));
  expect(root.querySelector("dashboard-content-translation-window")!.languages).toEqual([
    "en",
    "es",
  ]);
  expect(api.saveContentTranslations).not.toHaveBeenCalled();
});

it("links the reviewed name and keeps a staff spelling note with its own item", async () => {
  setLocale("en-GB");
  const api = reviewApi();
  const read = await api.getContentSuggestions();
  read.suggestions.push({
    ...soup("staff", "dish", ""),
    language: null,
    cell: null,
    text: null,
    expected: null,
    offered: false,
    fix: { field: "internal", wrong: "Soup", right: "Soups" },
  });
  vi.mocked(api.getContentSuggestions).mockResolvedValue(read);
  const { form } = await mountWith(api, true);
  const root = form.shadowRoot!;
  const item = () => root.querySelector("dashboard-content-translation-window")!.shadowRoot!;
  const link = () => item().querySelector("a")!;
  expect(link().textContent?.trim()).toBe(result.rows[0]!.name);
  expect(link().getAttribute("href")).toBe("/products/product/dish");
  expect(item().textContent).toContain("Possible spelling fix: Soup → Soups");
  root.querySelector<HTMLElement>("[data-test=skip]")!.click();
  await vi.waitFor(() => expect(link().getAttribute("href")).toBe("/products/product/cake"));
  expect(item().textContent).not.toContain("Soups");
});

it("restores the search when the translator keeps typing on the current item", async () => {
  const { app, form } = await mountWith(reviewApi(), true);
  await edit(form, "My soup");
  const input = form
    .shadowRoot!.querySelector('wt-input[name="search"]')!
    .shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "cake");
  (await question(app)).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(input.value).toBe(""));
  expect(field(form).value).toBe("My soup");
});

it("keeps the search in place through an empty result and finds the next match", async () => {
  await page.viewport(1280, 900);
  const api = reviewApi();
  api.getContentTranslationReferences = async ({ search }) =>
    search === "none" ? [] : [{ kind: "product", id: search ? "cake" : "dish" }];
  const { form } = await mountWith(api, true);
  const root = form.shadowRoot!;
  const input = root.querySelector('wt-input[name="search"]')!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "none");
  await vi.waitFor(() => expect(root.querySelector("[data-test=complete]")).toBeTruthy());
  expect(root.querySelector("wt-modal")!.size).toBe("wide");
  await userEvent.fill(input, "cake");
  await vi.waitFor(() => expect(field(form, "cake")?.value).toBe("Cake"));
});

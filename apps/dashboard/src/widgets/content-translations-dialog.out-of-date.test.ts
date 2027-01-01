import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import type {
  TranslationCell,
  TranslationCellEdit,
  TranslationItem,
  TranslationRef,
} from "@waitron/menu/src/content-translation-types.js";
import type { ContentSuggestionView, DashboardApi } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { ContentTranslationsDialog } from "./content-translations-dialog.js";
import "./content-translations-dialog.js";

registerIcons(DASHBOARD_ICONS);
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

const config = { defaultLanguage: "es", languages: ["es", "en", "fr"] };
const owners = { kind: "unit", parentId: null } as const;
const cell = (
  id: string,
  language: string,
  text: string,
  extra: Partial<TranslationCell> = {},
): TranslationCell => ({
  kind: "unit",
  id,
  language,
  field: "name",
  owners,
  text,
  inheritedText: null,
  effectiveText: text,
  defaultText: `Main ${id}`,
  inheritedDefaultText: null,
  effectiveDefaultText: `Main ${id}`,
  staffText: `STAFF ${id}`,
  expected: `read-${id}-${language}-${extra.field ?? "name"}`,
  eligible: true,
  unavailableReason: null,
  ...extra,
});
const item = (id: string, ...cells: TranslationCell[]): TranslationItem => ({
  kind: "unit",
  id,
  name: `STAFF ${id}`,
  owners,
  cells: [cell(id, "es", `Main ${id}`), ...cells],
});
const old = (id: string, language = "en") =>
  cell(id, language, `Name ${id} ${language}`, { was: `Old ${id}` });
const edit = (id: string, language: string, text: string, field = "name") => ({
  kind: "unit",
  id,
  language,
  field,
  text,
  expected: `read-${id}-${language}-${field}`,
});
const offer = (
  id: string,
  extra: Partial<ContentSuggestionView> = { text: `Suggested ${id}` },
): ContentSuggestionView => ({
  id: `offer-${id}`,
  kind: "unit",
  itemId: id,
  item: { name: `STAFF ${id}` },
  language: "en",
  text: null,
  placeholder: false,
  fix: null,
  offered: false,
  stale: false,
  cell: { kind: "unit", id, language: "en", field: "name" },
  expected: `read-${id}-en-name`,
  ...extra,
});

async function mount(
  items: TranslationItem[],
  properties: Partial<ContentTranslationsDialog> = {},
  suggestions: ContentSuggestionView[] = [],
) {
  const settle = (edits: TranslationCellEdit[]) => {
    for (const row of items)
      row.cells = row.cells.map((current) => {
        const saved = edits.find(
          (each) =>
            each.id === current.id &&
            each.language === current.language &&
            each.field === current.field,
        );
        return saved ? { ...current, text: saved.text, was: undefined } : current;
      });
  };
  const read = {
    config: properties.config ?? config,
    required: [],
    configuration: "one",
    next: null,
  };
  const api = {
    getContentTranslationReferences: async () => items.map(({ kind, id }) => ({ kind, id })),
    getContentTranslationTargets: vi.fn(
      async ({ languages, targets }: { languages: string[]; targets: TranslationRef[] }) => ({
        ...read,
        total: 1,
        rows: items
          .filter((row) => row.id === targets[0]!.id)
          .map((row) => ({
            ...row,
            cells: row.cells.filter((each) => languages.includes(each.language)),
          })),
      }),
    ),
    getContentSuggestions: async () => ({ ...read, run: null, suggestions, service: "on" }),
    saveContentTranslations: vi.fn(async ({ edits }: { edits: TranslationCellEdit[] }) => {
      settle(edits);
      return { saved: edits.map((each) => cell(each.id, each.language, each.text!, each)) };
    }),
  };
  const { el } = await mountWidget<ContentTranslationsDialog>(
    "dashboard-content-translations-dialog",
    {
      open: true,
      initialShow: "outdated",
      config,
      api: api as unknown as DashboardApi,
      ...properties,
    },
  );
  await shows(el, items[0]!.id);
  return { el, api };
}
const view = (el: ContentTranslationsDialog) =>
  el.shadowRoot!.querySelector("dashboard-content-translation-window")!;
async function shows(el: ContentTranslationsDialog, id: string) {
  await vi.waitFor(() => {
    expect(view(el).rows.map((row) => row.id)).toEqual([id]);
    expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
    expect(save(el).loading).toBe(false);
  });
  await view(el).updateComplete;
}
const field = (el: ContentTranslationsDialog, id: string, language = "en", name = "name") =>
  view(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name="translation-unit-${id}-${language}-${name}"]`,
  )!;
const native = (input: HTMLElement) => input.shadowRoot!.querySelector("input")!;
const spoken = (input: HTMLElement) =>
  (native(input).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => input.shadowRoot!.getElementById(id)?.textContent)
    .join(" ");
const save = (el: ContentTranslationsDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
const foot = (el: ContentTranslationsDialog) => ({
  text: save(el).textContent!.trim(),
  variant: save(el).variant,
  disabled: save(el).disabled,
});
const KEEP = { text: "Keep as it is", variant: "secondary", disabled: false };
const SAVE = { text: "Save and next", variant: "primary", disabled: false };
const NOTHING_TO_SAVE = { text: "Save and next", variant: "secondary", disabled: true };
const refusal = (el: ContentTranslationsDialog) =>
  el.shadowRoot!.querySelector("wt-form-actions")!.error;
async function type(el: ContentTranslationsDialog, id: string, text: string, language = "en") {
  await userEvent.fill(native(field(el, id, language)), text);
  await el.updateComplete;
}

it("says in amber what the main name and abbreviation were, in the field's spoken description", async () => {
  const { el } = await mount(
    [
      item(
        "tray",
        old("tray"),
        cell("tray", "en", "tr", { field: "abbreviation", was: "ol" }),
        old("tray", "fr"),
      ),
    ],
    { reviewLanguage: "en" },
  );
  const name = field(el, "tray");
  expect(spoken(name)).toBe("Spanish name has changed. Was: Old tray");
  expect(spoken(field(el, "tray", "en", "abbreviation"))).toBe(
    "Spanish abbreviation has changed. Was: ol",
  );
  expect(spoken(field(el, "tray", "es"))).toBe("");
  expect(field(el, "tray", "fr")).toBeNull();
  const amber = document.createElement("i");
  amber.style.color = "var(--wt-color-warning)";
  view(el).shadowRoot!.append(amber);
  expect(getComputedStyle(name.shadowRoot!.querySelector("[part=help-text]")!).color).toBe(
    getComputedStyle(amber).color,
  );
  await type(el, "tray", "Platter");
  expect(spoken(field(el, "tray"))).toBe("Spanish name has changed. Was: Old tray");
});

it("puts the amber line before a spelling suggestion's own old name, and leaves the save to it", async () => {
  const { el, api } = await mount([item("tray", old("tray"))], {}, [
    offer("tray", { fix: { field: "en", wrong: "Name tray en", right: "Names tray en" } }),
  ]);
  const input = field(el, "tray");
  expect(input.value).toBe("Names tray en");
  expect(spoken(input)).toContain("Spanish name has changed. Was: Old tray");
  const grey = [...view(el).shadowRoot!.querySelectorAll(".image-file")].find(
    (line) => line.textContent!.trim() === "Was: Name tray en",
  )!;
  expect(
    input.shadowRoot!.querySelector("[part=help-text]")!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(grey.getBoundingClientRect().top);
  expect(foot(el)).toEqual(SAVE);
  input.querySelector<HTMLElement>("wt-icon-button")!.click();
  await el.updateComplete;
  expect(foot(el)).toEqual(SAVE);
  save(el).click();
  await vi.waitFor(() =>
    expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
      edits: [{ ...edit("tray", "en", "Name tray en"), suggestionId: "offer-tray" }],
    }),
  );
});

it("keeps exactly the shown out-of-date fields, then shows the next item without Keep", async () => {
  const { el, api } = await mount([
    item(
      "tray",
      old("tray"),
      cell("tray", "en", "tr", { field: "abbreviation", was: "ol" }),
      cell("tray", "fr", "Current"),
      cell("tray", "fr", "pl", {
        field: "abbreviation",
        was: "ol",
        eligible: false,
        unavailableReason: "inactive",
      }),
    ),
    item("box", cell("box", "en", "Crate")),
  ]);
  expect(foot(el)).toEqual(KEEP);
  save(el).click();
  await shows(el, "box");
  expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [edit("tray", "en", "Name tray en"), edit("tray", "en", "tr", "abbreviation")],
  });
  expect(foot(el)).toEqual(NOTHING_TO_SAVE);
});

it("leaves a base language the window does not show out of Keep", async () => {
  const { el, api } = await mount(
    [item("tray", old("tray"), old("tray", "en-GB")), item("box", old("box"))],
    { config: { ...config, languages: ["es", "en", "en-GB"] }, reviewLanguage: "en-GB" },
  );
  expect(foot(el)).toEqual(KEEP);
  save(el).click();
  await shows(el, "box");
  expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [edit("tray", "en-GB", "Name tray en-GB")],
  });
  expect(foot(el)).toEqual(NOTHING_TO_SAVE);
});

it("holds Keep as it is on the button, switched off, while the next out-of-date item loads", async () => {
  const { el, api } = await mount([item("tray", old("tray")), item("box", old("box"))]);
  const read = api.getContentTranslationTargets.getMockImplementation()!;
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  api.getContentTranslationTargets.mockImplementationOnce(async (query) => {
    await held;
    return read(query);
  });
  save(el).click();
  await vi.waitFor(() => expect(api.getContentTranslationTargets).toHaveBeenCalledTimes(2));
  await el.updateComplete;
  expect(view(el).rows).toEqual([]);
  expect(foot(el)).toEqual({ ...KEEP, disabled: true });
  arrive();
  await shows(el, "box");
  expect(foot(el)).toEqual(KEEP);
});

it("saves only the typed language, and offers Keep again once the saved text is typed back", async () => {
  const { el, api } = await mount([
    item("tray", old("tray"), old("tray", "fr")),
    item("box", old("box")),
  ]);
  await type(el, "tray", "Platter");
  expect(foot(el)).toEqual(SAVE);
  await type(el, "tray", "Name tray en");
  expect(foot(el)).toEqual(KEEP);
  await type(el, "tray", "Platter");
  save(el).click();
  await shows(el, "box");
  expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [edit("tray", "en", "Platter")],
  });
});

it("ignores the second press of a double click on the next item, whatever its button says", async () => {
  const blank = (id: string) => item(id, cell(id, "en", "", { text: null, effectiveText: null }));
  const { el, api } = await mount([item("tray", old("tray")), blank("box"), blank("jar")], {}, [
    offer("box"),
    offer("jar"),
  ]);
  const press = (detail: number) =>
    save(el)
      .shadowRoot!.querySelector("button")!
      .dispatchEvent(new MouseEvent("click", { detail, bubbles: true, composed: true }));
  expect(foot(el)).toEqual(KEEP);
  for (const [saves, next] of ["box", "jar"].entries()) {
    press(1);
    await shows(el, next);
    expect(foot(el)).toEqual(SAVE);
    press(2);
    await el.updateComplete;
    expect(api.saveContentTranslations).toHaveBeenCalledTimes(saves + 1);
  }
  press(1);
  await vi.waitFor(() => expect(api.saveContentTranslations).toHaveBeenCalledTimes(3));
});

it("stays on Everything's last item after Keep and reads it again", async () => {
  const { el, api } = await mount([item("tray", old("tray"))], { initialShow: "everything" });
  expect(foot(el)).toEqual(KEEP);
  save(el).click();
  await vi.waitFor(() => expect(api.getContentTranslationTargets).toHaveBeenCalledTimes(2));
  await shows(el, "tray");
  expect(spoken(field(el, "tray"))).toBe("");
  expect(foot(el)).toEqual({ ...NOTHING_TO_SAVE, text: "Save" });
});

it("reads the item again when it changed before Keep, and says so", async () => {
  const items = [item("tray", old("tray")), item("box", old("box"))];
  const { el, api } = await mount(items);
  api.saveContentTranslations.mockImplementationOnce(async () => {
    items[0]!.cells[1] = cell("tray", "en", "Renamed", { was: "Older tray", expected: "newer" });
    throw { code: "content.translation_stale" };
  });
  save(el).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("content.translation_stale")));
  await shows(el, "tray");
  expect(field(el, "tray").value).toBe("Renamed");
  expect(el.shadowRoot!.querySelector("[data-review]")).toBeNull();
  expect(foot(el)).toEqual(KEEP);
  save(el).click();
  await shows(el, "box");
  expect(api.saveContentTranslations).toHaveBeenLastCalledWith({
    edits: [{ ...edit("tray", "en", "Renamed"), expected: "newer" }],
  });
});

it("reads the item again when Keep could not be confirmed, says so, and lets it be pressed again", async () => {
  const { el, api } = await mount([item("tray", old("tray")), item("box", old("box"))]);
  api.saveContentTranslations.mockRejectedValueOnce({ code: "connection.failed" });
  save(el).click();
  await vi.waitFor(() => expect(refusal(el)).toBe("The save could not be confirmed."));
  await shows(el, "tray");
  expect(api.getContentTranslationTargets).toHaveBeenCalledTimes(2);
  expect(el.shadowRoot!.querySelector("[data-test=review-batch]")).toBeNull();
  expect(foot(el)).toEqual(KEEP);
  save(el).click();
  await shows(el, "box");
  expect(api.saveContentTranslations.mock.calls[1]).toEqual(
    api.saveContentTranslations.mock.calls[0],
  );
});

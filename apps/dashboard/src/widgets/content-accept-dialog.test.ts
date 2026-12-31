import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TranslationCellEdit } from "@waitron/menu/src/content-translation-types.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./content-accept-dialog.js";
import type { ContentAcceptDialog } from "./content-accept-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

const name = (id: string, language: string): TranslationCellEdit => ({
  kind: "product",
  id,
  field: "name",
  language,
  expected: "existing",
  text: "Bread",
});
const blanks = [name("1", "fr"), name("2", "fr"), name("1", "ca")];
const replacement = name("3", "fr");
const correction = name("1", "es");

async function show(props: Partial<ContentAcceptDialog> = {}) {
  setLocale("en-GB");
  const { el } = await mountWidget<ContentAcceptDialog>("dashboard-content-accept-dialog", {
    main: "es",
    blanks,
    replacements: [replacement],
    corrections: [correction],
    ...props,
  });
  const root = el.shadowRoot!;
  const modal = root.querySelector("wt-modal")!;
  await vi.waitFor(() => expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true));
  const sent: TranslationCellEdit[][] = [];
  el.addEventListener("accept-names", (event) =>
    sent.push((event as CustomEvent<TranslationCellEdit[]>).detail),
  );
  const accept = root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button:not([slot])")!;
  return { el, root, modal, sent, accept };
}

it("offers blank names by language without switches when no saved names would change", async () => {
  const { root, modal, accept, sent } = await show({ replacements: [], corrections: [] });
  expect.soft(accept.variant).toBe("primary");
  expect(modal.size).toBe("compact");
  expect(modal.heading).toBe("Accept suggestions?");
  expect([...root.querySelectorAll("li")].map((row) => row.textContent?.trim())).toEqual([
    "Catalan: 1 name",
    "French: 2 names",
  ]);
  expect(root.querySelector("wt-switch")).toBeNull();
  await userEvent.click(accept);
  expect(sent).toEqual([blanks]);
});

it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])("keeps replacements (%s) and main corrections (%s) independent", async (replace, correct) => {
  const { root, accept, sent } = await show();
  const switches = [...root.querySelectorAll("wt-switch")];
  expect(switches.map((control) => control.label)).toEqual([
    "Replace translations you already have (1)",
    "Correct your Spanish names (1)",
  ]);
  if (replace) await userEvent.click(switches[0]!);
  if (correct) await userEvent.click(switches[1]!);
  await userEvent.click(accept);
  expect(sent).toEqual([
    [...blanks, ...(replace ? [replacement] : []), ...(correct ? [correction] : [])],
  ]);
});

it("requires a choice for corrections alone and drops it on Cancel", async () => {
  const { root, accept, sent, modal } = await show({ blanks: [], replacements: [] });
  expect(accept.disabled).toBe(true);
  expect(accept.variant).toBe("secondary");
  await userEvent.click(root.querySelector("wt-switch")!);
  expect(accept.disabled).toBe(false);
  expect(accept.variant).toBe("primary");
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(root.querySelector('wt-button[slot="cancel"]')!);
  await closed;
  expect(sent).toEqual([]);
  expect(root.querySelector("wt-switch")!.checked).toBe(false);
});

it("uses ordinary Spanish counts for names in the confirmation", async () => {
  const { el, root } = await show({
    blanks: Array.from({ length: 1050 }, (_, i) => name(String(i), "fr")),
  });
  setLocale("es-ES");
  await el.updateComplete;
  expect(root.querySelector("li")?.textContent).toContain("1050");
});

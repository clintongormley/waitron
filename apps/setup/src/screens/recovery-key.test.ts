import { afterEach, beforeAll, expect, it } from "vitest";
import { page } from "vitest/browser";
import { encodeMasterKeyCode } from "@waitron/shared";
import type { WtMasterKeyInput } from "@waitron/ui";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { recoveryPackPdf } from "../../test/recovery-pack-pdf.js";

const KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));
const HINT = "It is on the first page of the recovery pack.";
const REFUSED = "The key was refused.";
const EN = MASTER_KEY_FIELD_WORDS.en;

/** The parts this field reads of the form `apps/server/src/recovery-sign-in.ts` and
 * `recovery-administrator.ts` draw. */
function draw({ lang = "en-GB", input = "", refusal = "" } = {}) {
  document.body.innerHTML = `<main><form method="post" class="box-form" novalidate>
<setup-recovery-key lang="${lang}"><div class="field"><label for="recovery-key">Master key</label>
<input type="password" id="recovery-key" name="masterKey" autocomplete="off" required${input}>
${refusal && `<p id="recovery-key-error">${refusal}</p>`}</div><p slot="hint" class="hint">${HINT}</p></setup-recovery-key>
<button type="submit" name="choice" value="keep" formnovalidate>Stop</button>
<button type="submit" name="choice" value="move">Start</button></form></main>`;
  const form = document.querySelector("form")!;
  const sent: (string | null)[][] = [];
  // Heard after the field's own listener; the page itself is never left.
  form.addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const data = new FormData(form, event.submitter);
    sent.push([data.get("choice") as string, data.get("masterKey") as string]);
  });
  return { form, sent, field: document.querySelector<WtMasterKeyInput>("wt-master-key-input")! };
}

const box = (label = EN.label) => page.getByLabelText(label);
const press = (name: string) => page.getByRole("button", { name, exact: true }).click();

beforeAll(async () => {
  draw();
  await import("../main.js");
  await customElements.whenDefined("setup-recovery-key");
});

afterEach(() => document.body.replaceChildren());

it("puts the key a person types into the form in place of the plain input", async () => {
  const { form, sent } = draw({ lang: "es-ES" });
  await box(MASTER_KEY_FIELD_WORDS.es.label).fill(KEY.replaceAll(" ", "").toLowerCase());
  await expect.element(page.getByText(HINT)).toBeVisible();
  expect(form.querySelector<HTMLInputElement>("[name=masterKey]")!.checkVisibility()).toBe(false);
  await press("Start");
  expect(sent).toEqual([["move", KEY]]);
});

it("takes the key from the recovery pack's PDF and tells the page's form", async () => {
  const { form, field, sent } = draw();
  const packKey = encodeMasterKeyCode(new Uint8Array(16).fill(1));
  const told: unknown[] = [];
  // After a refused press, `apps/server/src/guide-pages.ts` checks the form again on this event.
  form.addEventListener("input", () => told.push(new FormData(form).get("masterKey")));
  chooseFiles(field, await recoveryPackPdf(null));
  await field.pdfRead;
  expect(told.at(-1)).toBe(packKey);
  await press("Start");
  expect(sent).toEqual([["move", packKey]]);
});

it("stops an empty form and marks the field until a key is typed", async () => {
  const { sent } = draw();
  await expect.element(box()).toHaveAttribute("aria-invalid", "false");
  await press("Start");
  await expect.element(box()).toHaveAttribute("aria-invalid", "true");
  await box().fill(KEY);
  await expect.element(box()).toHaveAttribute("aria-invalid", "false");
  expect(sent).toEqual([]);
});

it("stops a partly typed key and says it is not whole", async () => {
  const { sent } = draw();
  await box().fill(KEY.slice(0, 9));
  await expect.element(page.getByText(EN.notWhole)).not.toBeInTheDocument();
  await press("Start");
  await expect.element(page.getByText(EN.notWhole)).toBeVisible();
  expect(sent).toEqual([]);
});

it("lets Stop through with no key", async () => {
  const { sent } = draw();
  await press("Stop");
  expect(sent).toEqual([["keep", ""]]);
});

it("shows the server's refusal until the key is changed", async () => {
  draw({ input: ' autofocus aria-invalid="true"', refusal: REFUSED });
  await expect.element(page.getByText(REFUSED)).toBeVisible();
  await expect.element(box()).toHaveAttribute("aria-invalid", "true");
  await box().fill(KEY);
  await expect.element(page.getByText(REFUSED)).not.toBeInTheDocument();
});

it("marks the field the server found empty", async () => {
  draw({ input: ' autofocus aria-invalid="true"' });
  await expect.element(box()).toHaveAttribute("aria-invalid", "true");
});

it("keeps a key the plain input already holds", async () => {
  const { sent } = draw({ input: ` value="${KEY}"` });
  await expect.element(box()).toHaveValue(KEY);
  await press("Start");
  expect(sent).toEqual([["move", KEY]]);
});

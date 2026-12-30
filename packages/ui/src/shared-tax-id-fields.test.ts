import { render } from "lit";
import { expect, it, vi } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { lettersError, sharedTaxIdFields } from "./shared-tax-id-fields.js";

const WHY = "Each venue's invoices must start differently. Cannot be changed once live.";
const host = document.createElement("div");

function draw(over: Partial<Parameters<typeof sharedTaxIdFields>[0]> = {}) {
  const fields = {
    ...{ value: { on: true, letters: "B2" }, error: "", locale: "en-GB" },
    ...{ change: vi.fn(), onLeave: vi.fn(), onKeydown: vi.fn() },
  };
  render(sharedTaxIdFields({ ...fields, ...over }), host);
  const find = (name: string) => host.querySelector(`[name=${name}][data-test=${name}]`)!;
  const [shared, letters] = [find("sharedTaxId"), find("invoiceNumberPrefix")];
  return { ...fields, shared, letters, line: host.querySelector("p")! };
}

function has(element: Element, expected: string) {
  const names = expected.split("; ").map((pair) => pair.split("=")[0]!);
  expect(names.map((name) => `${name}=${element.getAttribute(name)}`).join("; ")).toBe(expected);
}

it("off, it asks only whether another venue shares the tax ID", () => {
  const { shared, letters, line } = draw({ value: { on: false, letters: "B2" } });
  expect([letters, line]).toEqual([null, null]);
  expect(shared).toHaveProperty("checked", false);
  has(shared, "class=field; description=; disabled=null");
});

it("on, it says why, asks for the letters, shows the error, and disables both", () => {
  const { shared, letters, line } = draw();
  expect(shared).toHaveProperty("checked", true);
  has(shared, `class=field with-hint; description=${WHY}`);
  expect(line.textContent).toBe(WHY);
  has(line, "class=field-hint; aria-hidden=true");
  expect(letters).toHaveProperty("value", "B2");
  has(letters, "class=field; error=; required=; invalid=null; disabled=null; autocomplete=off");
  has(letters, "autocapitalize=characters; autocorrect=off; spellcheck=false");
  draw({ error: "Wrong", disabled: true });
  has(letters, "error=Wrong; invalid=; disabled=");
  has(shared, "disabled=");
  const withLine = vi.fn();
  for (const on of [false, true]) draw({ value: { on, letters: "" }, withLine });
  expect(withLine.mock.calls.map(([, why]) => why)).toEqual([null, WHY]);
});

it("gives a change once, with the other half kept, and tells of leaving and of a key", () => {
  const { shared, letters, change, onLeave, onKeydown } = draw();
  const heard = vi.fn();
  host.addEventListener("wt-change", heard);
  const send = (from: Element, detail: object) =>
    from.dispatchEvent(new CustomEvent("wt-change", { detail, bubbles: true }));
  send(shared, { checked: false });
  send(letters, { value: "C3" });
  expect(change).toHaveBeenNthCalledWith(1, { on: false, letters: "B2" });
  expect(change).toHaveBeenNthCalledWith(2, { on: true, letters: "C3" });
  expect([heard.mock.calls, onLeave.mock.calls]).toEqual([[], []]);
  const enter = new KeyboardEvent("keydown", { key: "Enter" });
  for (const event of [new FocusEvent("focusout"), enter]) letters.dispatchEvent(event);
  expect(onLeave).toHaveBeenCalledOnce();
  expect(onKeydown).toHaveBeenCalledExactlyOnceWith(enter);
});

it("says all of it in each language, Valencian with two of its own", () => {
  const said = (locale: string) => {
    const { shared, letters } = draw({ locale });
    const errors = ["b-2", "barcentro"].map((typed) => lettersError(typed, locale));
    const [why, hint] = [shared.getAttribute("description"), letters.getAttribute("hint")];
    return [shared.getAttribute("label"), letters.getAttribute("label"), why, hint, ...errors];
  };
  const [english, catalan] = [said("en-GB"), said("ca-ES")];
  expect(english).toEqual([
    ...["Another venue uses this same tax ID", "Invoice numbers start with", WHY],
    ...["Up to 6 letters or digits, e.g. B2", "“-” is not a letter from A to Z or a digit."],
    "This is longer than 6 characters.",
  ]);
  for (const locale of ["ca-ES", "ca-ES-valencia", "es-ES", "gl-ES", "eu-ES"]) {
    expect(said(locale).filter((word, at) => !word || word === english[at])).toEqual([]);
    expect(said(locale)[4]).toMatch(/^«-»/);
  }
  const own = said("ca-ES-valencia").map((word, at) => word !== catalan[at]);
  expect(own).toEqual([true, true, false, false, false, false]);
  expect(["b 2", " "].map((typed) => lettersError(typed, "es-ES"))).toEqual(["", EMPTY_REQUIRED]);
});

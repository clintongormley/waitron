import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "lit";
import { formatMoney } from "@waitron/shared";
import { applyTokens, type WtButton, type WtShareList } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import { ShareRun } from "../state/share-run.js";
import { quietPayStyles } from "./quiet-pay.js";
import { shareList } from "./share-pay.js";

const originalLocale = currentLocale();
let host: HTMLElement;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  host.style.inlineSize = "366px";
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  setLocale(originalLocale);
});

/** The last guest to pay, paying €18.33, drawn with the pay screen's styles. */
async function drawn(busy = false) {
  const root = host.attachShadow({ mode: "open" });
  applyTokens(host);
  root.adoptedStyleSheets = quietPayStyles.map((style) => style.styleSheet!);
  const row = { amount: "1.83", busy, change: () => {} };
  render(shareList(new ShareRun(), 1, "18.33", "18.33", row), root);
  const list = root.querySelector<WtShareList>("wt-share-list")!;
  await list.updateComplete;
  const change = root.querySelector<WtButton>("[data-share-tip-change]")!;
  await change.updateComplete;
  return { list, row: root.querySelector<HTMLElement>("[data-share-tip]")!, change };
}

const words = (row: HTMLElement) => [...row.children].map((part) => part.textContent!.trim());
const press = (change: WtButton) => change.shadowRoot!.querySelector<HTMLButtonElement>("button")!;

describe("the paying guest's tip", () => {
  it("stands under their share, its amount and Change ending where the share does, inside the list", async () => {
    const { list, row, change } = await drawn();
    expect(words(row)).toEqual(["Tip", formatMoney("1.83", "en"), "Change"]);
    const share = list.shadowRoot!.querySelector('li[aria-current="step"] [data-amount]')!;
    const right = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().right;
    };
    expect(right(row.children[1]!)).toBeCloseTo(right(share), 0);
    expect(right(change)).toBeCloseTo(right(share), 0);
    const button = press(change).getBoundingClientRect();
    expect(button.height).toBeGreaterThanOrEqual(44);
    const listed = list.shadowRoot!.querySelector("ol")!.getBoundingClientRect();
    expect(button.bottom).toBeLessThanOrEqual(listed.bottom - 1);
    change.focus();
    expect(getComputedStyle(press(change)).outlineOffset).toBe("-2px");
  });

  it("cannot be changed while a payment is being sent", async () => {
    expect(press((await drawn(true)).change).disabled).toBe(true);
  });

  it.each([
    ["en", "Tip", "Change", "Change tip"],
    ["es", "Propina", "Cambiar", "Cambiar la propina"],
    ["ca-ES", "Propina", "Canvia", "Canvia la propina"],
    ["ca-ES-valencia", "Propina", "Canvia", "Canvia la propina"],
    ["gl-ES", "Propina", "Cambia", "Cambia a propina"],
    ["eu-ES", "Eskupekoa", "Aldatu", "Aldatu eskupekoa"],
  ])("is named in %s, Change saying what it changes", async (language, tip, change, spoken) => {
    setLocale(language);
    const shown = await drawn();
    const [label, , link] = words(shown.row);
    expect([label, link]).toEqual([tip, change]);
    expect(press(shown.change).getAttribute("aria-label")).toBe(spoken);
  });
});

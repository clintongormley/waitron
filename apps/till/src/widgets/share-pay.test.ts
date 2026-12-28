import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { formatMoney } from "@waitron/shared";
import { applyTokens, type WtButton, type WtShareList } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import { ShareRun } from "../state/share-run.js";
import { quietPayStyles } from "./quiet-pay.js";
import { shareList, type ShareTip } from "./share-pay.js";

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

/** Four guests, the first paying €18.33, drawn with the pay screen's styles. */
async function drawn(tip?: Partial<ShareTip>) {
  const root = host.attachShadow({ mode: "open" });
  applyTokens(host);
  root.adoptedStyleSheets = quietPayStyles.map((style) => style.styleSheet!);
  const row = tip && { amount: "1.83", busy: false, change: () => {}, ...tip };
  render(shareList(new ShareRun(), 4, "18.33", "73.30", undefined, row), root);
  const list = root.querySelector<WtShareList>("wt-share-list")!;
  await list.updateComplete;
  const change = root.querySelector<WtButton>("[data-share-tip-change]");
  await change?.updateComplete;
  return { list, row: root.querySelector<HTMLElement>("[data-share-tip]"), change };
}

const words = (row: HTMLElement) => [...row.children].map((part) => part.textContent!.trim());
const press = (change: WtButton) => change.shadowRoot!.querySelector<HTMLButtonElement>("button")!;

describe("the paying guest's tip", () => {
  it("stands under their share, its amount and Change ending where the share does", async () => {
    const { list, row, change } = await drawn({});
    expect(words(row!)).toEqual(["Tip", formatMoney("1.83", "en"), "Change"]);
    const share = list.shadowRoot!.querySelector('li[aria-current="step"] [data-amount]')!;
    const right = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().right;
    };
    expect(right(row!.children[1]!)).toBeCloseTo(right(share), 0);
    expect(right(change!)).toBeCloseTo(right(share), 0);
    expect(press(change!).getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("answers Change", async () => {
    const pressed = vi.fn();
    const { change } = await drawn({ change: pressed });
    press(change!).click();
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("cannot be changed while a payment is being sent", async () => {
    const { change } = await drawn({ busy: true });
    expect(press(change!).disabled).toBe(true);
  });

  it("has no row where there is no tip", async () => {
    expect((await drawn()).row).toBeNull();
  });

  it.each([
    ["en", "Tip", "Change", "Change tip"],
    ["es", "Propina", "Cambiar", "Cambiar la propina"],
    ["ca-ES", "Propina", "Canvia", "Canvia la propina"],
    ["ca-ES-valencia", "Propina", "Canvia", "Canvia la propina"],
    ["gl-ES", "Propina", "Cambia", "Cambia a propina"],
    ["eu-ES", "Eskupekoa", "Aldatu", "Aldatu eskupekoa"],
  ])("is named in %s, Change saying what it changes to a screen reader", async (...expected) => {
    const [language, tip, change, spoken] = expected;
    setLocale(language);
    const shown = await drawn({});
    const [label, , link] = words(shown.row!);
    expect([label, link]).toEqual([tip, change]);
    expect(press(shown.change!).getAttribute("aria-label")).toBe(spoken);
  });
});

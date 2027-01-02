import { ALLERGEN_CODES, allergenName } from "@waitron/shared";
import { LitElement, html } from "lit";
import { afterEach, expect, it } from "vitest";
import { allergenGridStyles } from "./allergen-choices.js";
import { baseStyles } from "./base-styles.js";
import { GuestAllergenGrid } from "./guest-allergen-grid.js";
import { cleanup, mount } from "./test-helpers.js";
import { togglePillStyles } from "./toggle-pill.js";

class GridHost extends LitElement {
  static override properties = { shown: { type: Boolean }, codesOnly: { type: Boolean } };
  static override styles = [baseStyles, togglePillStyles, allergenGridStyles];
  declare shown: boolean;
  declare codesOnly: boolean;
  readonly grid = new GuestAllergenGrid(this, () => "en");
  readonly pressed: unknown[] = [];
  constructor() {
    super();
    this.shown = true;
    this.codesOnly = false;
  }
  override render() {
    if (!this.shown) return html``;
    return html`${this.grid.measure()}
      <div class="allergen-grid" ?data-single-column=${this.grid.columns === 1}>
        ${this.grid.choices(
          { allergens: { nuts: { kinds: ["walnuts"] }, gluten: {} } },
          2,
          true,
          (...press) => this.pressed.push(press),
          this.codesOnly ? undefined : (...press) => this.pressed.push(press),
        )}
      </div>`;
  }
}
customElements.define("test-guest-allergen-grid", GridHost);

afterEach(cleanup);

const draw = async () =>
  (await mount("<test-guest-allergen-grid></test-guest-allergen-grid>")) as GridHost;
const button = (el: GridHost, name: string) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`button[name="${name}"]`)!;

it("draws every allergen, with the kinds of a chosen cereal or nut, and tells of each press", async () => {
  const el = await draw();
  expect(
    [...el.shadowRoot!.querySelectorAll("[data-code]")].map((b) => b.getAttribute("data-code")),
  ).toEqual([...ALLERGEN_CODES]);
  expect(button(el, "guest-2-allergen-nuts").getAttribute("aria-pressed")).toBe("true");
  expect(button(el, "guest-2-allergen-milk").getAttribute("aria-pressed")).toBe("false");
  expect(button(el, "guest-2-nuts-walnuts").getAttribute("aria-pressed")).toBe("true");
  // Only the group with no kind chosen is wrong.
  const groups = [...el.shadowRoot!.querySelectorAll(".allergen-kinds")];
  expect(groups.map((g) => [g.getAttribute("aria-label"), g.getAttribute("aria-invalid")])).toEqual(
    [
      [allergenName("gluten", "en"), "true"],
      [allergenName("nuts", "en"), "false"],
    ],
  );
  let heard = 0;
  el.addEventListener("click", () => heard++);
  button(el, "guest-2-allergen-nuts").click();
  button(el, "guest-2-allergen-milk").click();
  button(el, "guest-2-nuts-walnuts").click();
  button(el, "guest-2-nuts-almonds").click();
  expect(el.pressed).toEqual([
    ["nuts", false],
    ["milk", true],
    ["nuts", "walnuts", false],
    ["nuts", "almonds", true],
  ]);
  expect(heard).toBe(0);
});

it("draws no kinds for a caller that keeps only the allergens", async () => {
  const el = await draw();
  el.codesOnly = true;
  await el.updateComplete;
  expect(button(el, "guest-2-allergen-nuts").getAttribute("aria-pressed")).toBe("true");
  expect(el.shadowRoot!.querySelector(".allergen-kinds")).toBeNull();
});

it("uses two columns where the longest name fits twice, and one where it does not", async () => {
  const el = await draw();
  el.style.display = "block";
  el.style.width = "700px";
  await expect.poll(() => el.grid.columns).toBe(2);
  el.style.width = "200px";
  await expect.poll(() => el.grid.columns).toBe(1);
  // The grid goes and comes back, as when a switch hides it.
  el.shown = false;
  await el.updateComplete;
  el.style.width = "700px";
  el.shown = true;
  await expect.poll(() => el.grid.columns).toBe(2);
  // Taken out of the page and put back.
  const parent = el.parentElement!;
  el.remove();
  el.style.width = "200px";
  parent.append(el);
  el.requestUpdate();
  await expect.poll(() => el.grid.columns).toBe(1);
});

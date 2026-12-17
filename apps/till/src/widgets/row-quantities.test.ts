import { LitElement, css, html } from "lit";
import { property } from "lit/decorators.js";
import { afterEach, expect, it } from "vitest";
import { rowQuantitiesText } from "./row-quantities.js";
import { quantityCell, quantitySizerStyles, rowQuantity } from "./row-text.js";

class QuantityList extends LitElement {
  static override styles = [
    quantitySizerStyles,
    css`
      :host {
        --wt-space-1: 4px;
        --wt-space-5: 24px;
        --wt-font-size-lg: 18px;
        --wt-font-weight-bold: 600;
        font: 600 18px sans-serif;
      }
      li {
        display: grid;
        grid-template-columns: fit-content(40%) 1fr;
      }
      .row-qty {
        ${quantityCell}
      }
    `,
  ];
  @property({ attribute: false }) quantities: readonly string[] = [];
  override render() {
    return this.quantities.map(
      (quantity) => html`<li>${rowQuantity(quantity, quantity.includes(" "))}</li>`,
    );
  }
  widths() {
    return [...this.renderRoot.querySelectorAll(".row-qty")].map(
      (cell) => cell.getBoundingClientRect().width,
    );
  }
}
customElements.define("test-quantity-list", QuantityList);

afterEach(() => document.body.replaceChildren());

async function list(parent: Node, ...quantities: string[]) {
  const el = new QuantityList();
  el.quantities = quantities;
  el.style.setProperty("--row-quantities", rowQuantitiesText(quantities));
  parent.appendChild(el);
  await el.updateComplete;
  return el;
}

function screen() {
  const host = document.createElement("div");
  host.style.width = "600px";
  document.body.append(host);
  return host.attachShadow({ mode: "open" });
}

it.each([
  `1 12" tray`,
  "1 a\\b",
  "1 cook's cup",
  "1 123456789",
  "1 large\nglass",
  "1 large\rglass",
  "1 large\fglass",
  "1 large\r\nglass",
])("takes a unit of any characters: %j", async (quantity) => {
  const [counted, measured] = (await list(screen(), "1", quantity)).widths();
  expect(counted).toBeGreaterThan(28);
  expect(counted).toBe(measured);
});

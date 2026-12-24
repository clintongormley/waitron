import { html, nothing, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { baseStyles } from "./base-styles.js";
import "./components/wt-button.js";
import type { WtButton } from "./components/wt-button.js";
import { dangerIcon, dangerPanelStyles } from "./danger-panel.js";
import { applyTokens } from "./tokens/index.js";

let host: HTMLElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

async function mountPanel(withIcon: boolean, width = 560) {
  host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  applyTokens(host);
  host.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [baseStyles, dangerPanelStyles(".panel")].map(
    (style) => style.styleSheet!,
  );
  render(
    html`<div class="panel">
      ${withIcon ? dangerIcon("no-wifi") : nothing}
      <p data-danger-title>Can't reach the box.</p>
      <wt-button variant="secondary">Try again</wt-button>
    </div>`,
    root,
  );
  const button = root.querySelector<WtButton>("wt-button")!;
  await button.updateComplete;
  return {
    panel: root.querySelector<HTMLElement>(".panel")!,
    icon: root.querySelector<SVGElement>("[data-danger-icon]"),
    title: root.querySelector<HTMLElement>("[data-danger-title]")!,
    button,
  };
}

it("fills the panel with the danger tint, lifts it with the shadow and rounds it by 10", async () => {
  const { panel } = await mountPanel(true);
  const look = getComputedStyle(panel);
  expect(look.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(look.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(look.borderTopLeftRadius).toBe("10px");
  expect(look.borderBottomRightRadius).toBe("10px");
  expect(look.borderTopWidth).toBe("0px");
  expect([look.paddingTop, look.paddingInlineStart]).toEqual(["10px", "14px"]);
});

it("sets the title in bold 15, after the icon drawn 22 wide in the danger colour", async () => {
  const { panel, icon, title } = await mountPanel(true);
  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(getComputedStyle(title).fontSize).toBe("15px");
  expect(getComputedStyle(title).marginTop).toBe("0px");
  const drawn = icon!.getBoundingClientRect();
  const edge = panel.getBoundingClientRect();
  expect(getComputedStyle(icon!).color).toBe("rgb(21, 22, 23)");
  expect(drawn.width).toBe(22);
  const words = title.getBoundingClientRect();
  expect(drawn.left - edge.left).toBe(14);
  expect(drawn.top + drawn.height / 2).toBeCloseTo(words.top + words.height / 2, 0);
  expect(drawn.right).toBeLessThan(words.left);
});

it("sets the font size of both the title and the icon to the chosen size", async () => {
  const { title, icon } = await mountPanel(true);
  host!.style.setProperty("--wt-danger-title-size", "20px");
  expect(getComputedStyle(title).fontSize).toBe("20px");
  expect(getComputedStyle(icon!).fontSize).toBe("20px");
});

it("starts the words beside the icon on centred screens and avoids a lone last word", async () => {
  const { title } = await mountPanel(true, 180);
  host!.style.textAlign = "center";
  expect.soft(getComputedStyle(title).textAlign).toBe("start");
  expect(getComputedStyle(title).textWrapStyle).toBe("balance");
});

it("ends the title's line with the button, 44 tall and centred on the words, when it fits", async () => {
  const { panel, title, button } = await mountPanel(true);
  const words = title.getBoundingClientRect();
  const control = button.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const edge = panel.getBoundingClientRect();
  expect(control.height).toBe(44);
  expect(edge.right - control.right).toBeCloseTo(14, 0);
  expect(control.left).toBeGreaterThan(words.right);
  expect(control.top + control.height / 2).toBeCloseTo(words.top + words.height / 2, 0);
});

it("puts the button under the title on the right, when the line is too narrow", async () => {
  const { panel, title, button } = await mountPanel(true, 180);
  const words = title.getBoundingClientRect();
  const control = button.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  expect(control.height).toBe(44);
  expect(control.top).toBeGreaterThanOrEqual(words.bottom);
  expect(panel.getBoundingClientRect().right - control.right).toBeCloseTo(14, 0);
});

it("breaks a long unbroken word in the title inside the panel", async () => {
  const { panel, title } = await mountPanel(true, 220);
  title.textContent = "A".repeat(60);
  const text = document.createRange();
  text.selectNodeContents(title);
  expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
    panel.getBoundingClientRect().right,
  );
});

it("without an icon, gives the title the panel's only column", async () => {
  const { panel, icon, title, button } = await mountPanel(false);
  expect(icon).toBeNull();
  const edge = panel.getBoundingClientRect();
  const words = title.getBoundingClientRect();
  expect(words.left - edge.left).toBe(14);
  expect(edge.right - button.getBoundingClientRect().right).toBeCloseTo(14, 0);
});

it("without an icon, puts a wrapped button at the panel's right edge, under the title", async () => {
  const { panel, title, button } = await mountPanel(false, 160);
  const words = title.getBoundingClientRect();
  expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(words.bottom);
  expect(panel.getBoundingClientRect().right - button.getBoundingClientRect().right).toBeCloseTo(
    14,
    0,
  );
});

const longTitle = "The order lists and the waiting orders could not refresh.";

it.each([
  ["the title alone", false],
  ["the title and a second line", true],
] as const)(
  "keeps %s, when long, beside the icon in a narrow panel, with room for the button alongside",
  async (_case, secondLine) => {
    host = document.createElement("div");
    host.style.width = "300px";
    document.body.append(host);
    applyTokens(host);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseStyles, dangerPanelStyles(".panel")].map(
      (style) => style.styleSheet!,
    );
    render(
      html`<div class="panel">
        ${dangerIcon("warning")}
        ${
          secondLine
            ? html`<div data-danger-words>
                <p data-danger-title>${longTitle}</p>
                <p>Trying again in 5 seconds.</p>
              </div>`
            : html`<p data-danger-title>${longTitle}</p>`
        }
        <wt-button variant="secondary">Try again</wt-button>
      </div>`,
      root,
    );
    const button = root.querySelector<WtButton>("wt-button")!;
    await button.updateComplete;
    const icon = root.querySelector("[data-danger-icon]")!.getBoundingClientRect();
    const title = root.querySelector("[data-danger-title]")!.getBoundingClientRect();
    const words = (
      secondLine
        ? root.querySelector("[data-danger-words]")!
        : root.querySelector("[data-danger-title]")!
    ).getBoundingClientRect();
    const control = button.getBoundingClientRect();
    expect(title.height).toBeGreaterThan(icon.height);
    expect(words.left).toBeGreaterThan(icon.right);
    expect(words.top).toBeLessThanOrEqual(icon.top);
    expect(words.bottom).toBeGreaterThanOrEqual(icon.bottom);
    expect(control.left).toBeGreaterThan(words.right);
    expect(control.top).toBeLessThan(words.bottom);
  },
);

function firstLineMiddle(title: Element): number {
  const range = document.createRange();
  range.selectNodeContents(title);
  const line = range.getClientRects()[0]!;
  return line.top + line.height / 2;
}

it.each([
  ["a title wrapping to two lines", 260, longTitle, false],
  ["a wrapping title and a second line", 260, longTitle, true],
  ["a one-line title and a second line beside the button", 560, "Lists could not refresh.", true],
] as const)(
  "puts the icon's middle level with the title's first line for %s",
  async (_case, width, words, secondLine) => {
    host = document.createElement("div");
    host.style.width = `${width}px`;
    document.body.append(host);
    applyTokens(host);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseStyles, dangerPanelStyles(".panel")].map(
      (style) => style.styleSheet!,
    );
    render(
      html`<div class="panel">
        ${dangerIcon("warning")}
        ${
          secondLine
            ? html`<div data-danger-words>
                <p data-danger-title>${words}</p>
                <p>Trying again in 5 seconds.</p>
              </div>`
            : html`<p data-danger-title>${words}</p>`
        }
        <wt-button variant="secondary">Try again</wt-button>
      </div>`,
      root,
    );
    await root.querySelector<WtButton>("wt-button")!.updateComplete;
    const title = root.querySelector("[data-danger-title]")!;
    const icon = root.querySelector("[data-danger-icon]")!.getBoundingClientRect();
    const allWords = (
      secondLine ? root.querySelector("[data-danger-words]")! : title
    ).getBoundingClientRect();
    expect(allWords.height).toBeGreaterThan(icon.height * 1.5);
    expect(Math.abs(icon.top + icon.height / 2 - firstLineMiddle(title))).toBeLessThanOrEqual(1);
    expect(icon.right).toBeLessThan(allWords.left);
  },
);

it("leaves a menu review action under the plain message at its start edge", async () => {
  const { title, button } = await mountPanel(false, 220);
  title.removeAttribute("data-danger-title");
  title.textContent = "The menu changed while you were taking this order.";
  button.textContent = "Review";
  const words = title.getBoundingClientRect();
  const control = button.getBoundingClientRect();
  expect(control.top).toBeGreaterThanOrEqual(words.bottom);
  expect(control.left).toBeCloseTo(words.left, 0);
});

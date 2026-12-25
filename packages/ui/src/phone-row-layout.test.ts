import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { afterEach, expect, it, vi } from "vitest";
import { PhoneRowLayout, phoneRowLayoutProbe, phoneRowLayoutStyles } from "./phone-row-layout.js";
import { cleanup, frames, host, mount } from "./test-helpers.js";

/** A list screen in the shape the dashboard's have: an Add button that stays, and a list drawn once
 * the width is known, one way wide and another on a phone. */
@customElement("test-phone-row-screen")
class TestScreen extends LitElement {
  static override styles = phoneRowLayoutStyles;
  draws = 0;
  keepList = false;
  target: (focused: Element) => HTMLElement | null = (focused) =>
    focused.matches(".list") ? this.renderRoot.querySelector<HTMLElement>(".add") : null;
  readonly layout = new PhoneRowLayout(this, (focused) => this.target(focused));

  get list() {
    return this.renderRoot.querySelector<HTMLElement>(".list")!;
  }

  get add() {
    return this.renderRoot.querySelector<HTMLElement>(".add")!;
  }

  override render() {
    this.draws += 1;
    const phone = this.layout.narrow;
    return html`${phoneRowLayoutProbe}
      ${
        phone === undefined
          ? nothing
          : this.keepList || !phone
            ? html`<button class="list" ?data-phone=${phone}>Wide list</button>`
            : html`<button class="list phone" data-phone>Phone list</button>`
      }
      <div style="height: 3000px"></div>
      <button class="add">Add</button>`;
  }
}

afterEach(cleanup);

const WIDE = "1000px";
const PHONE = "390px";

async function screenAt(width: string, set: Partial<TestScreen> = {}) {
  await mount("<div></div>");
  host.style.width = width;
  const screen = Object.assign(new TestScreen(), set);
  host.append(screen);
  // Two updates and no frame: the first draw, then the one the measurement asks for.
  await screen.updateComplete;
  await screen.updateComplete;
  return screen;
}

async function resize(screen: TestScreen, width: string) {
  host.style.width = width;
  await frames(2);
  await screen.updateComplete;
}

const phoneList = (screen: TestScreen) => screen.list.hasAttribute("data-phone");

it.each([
  [PHONE, true],
  ["768px", true],
  ["769px", false],
  [WIDE, false],
])("at %s draws the phone list %s before the first frame", async (width, phone) => {
  const screen = await screenAt(width);
  expect([screen.layout.narrow, phoneList(screen)]).toEqual([phone, phone]);
});

it("follows its own width across the limit, and draws nothing again within one side of it", async () => {
  const screen = await screenAt(WIDE);
  await resize(screen, PHONE);
  expect(phoneList(screen)).toBe(true);
  const { draws } = screen;
  await resize(screen, "500px");
  expect(screen.draws).toBe(draws);
  await resize(screen, WIDE);
  expect(phoneList(screen)).toBe(false);
});

it("keeps its list while off the page, and measures again when it comes back", async () => {
  const screen = await screenAt(WIDE);
  await frames(2);
  screen.remove();
  await frames(2);
  expect(screen.layout.narrow).toBe(false);
  host.style.width = PHONE;
  host.append(screen);
  await frames(2);
  await screen.updateComplete;
  expect(phoneList(screen)).toBe(true);
  await resize(screen, WIDE);
  expect(phoneList(screen)).toBe(false);
});

it("decides nothing for a screen taken away before its first draw", async () => {
  await mount("<div></div>");
  const screen = new TestScreen();
  host.append(screen);
  screen.remove();
  await screen.updateComplete;
  await frames(1);
  expect(screen.layout.narrow).toBeUndefined();
});

it("moves focus from a list that goes to the control the screen names, without scrolling", async () => {
  const screen = await screenAt(WIDE);
  await frames(2);
  screen.list.focus();
  const scrolled = window.scrollY;
  await resize(screen, PHONE);
  await vi.waitFor(() => expect(screen.shadowRoot!.activeElement).toBe(screen.add));
  expect(screen.add.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  expect(window.scrollY).toBe(scrolled);
});

it("leaves focus where it is when the focused control stays", async () => {
  const screen = await screenAt(WIDE, { keepList: true });
  await frames(2);
  screen.list.focus();
  await resize(screen, PHONE);
  expect(phoneList(screen)).toBe(true);
  expect(screen.shadowRoot!.activeElement).toBe(screen.list);
});

it("asks for no control when nothing in the screen has focus", async () => {
  const target = vi.fn(() => null);
  const screen = await screenAt(WIDE, { target });
  await resize(screen, PHONE);
  expect(phoneList(screen)).toBe(true);
  expect(target).not.toHaveBeenCalled();
});

it("never draws a phone table wider than the phone limit", async () => {
  const screen = await screenAt(WIDE);
  const table = document.createElement("div");
  table.className = "phone-row-table";
  screen.shadowRoot!.append(table);
  expect(table.getBoundingClientRect().width).toBe(768);
});

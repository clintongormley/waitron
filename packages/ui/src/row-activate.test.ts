import { css, html, render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, focusByKeyboard, host, mount } from "./test-helpers.js";
import { pinnedRowLink, rowActivate, rowActivateStyles } from "./row-activate.js";
import "./components/wt-button.js";

afterEach(cleanup);

const tableStyles = css`
  table {
    border-collapse: collapse;
    width: 320px;
  }
  td {
    padding: var(--wt-space-3);
  }
`;

async function mountTable(
  onClick: (opener: HTMLButtonElement) => void,
  extra = css``,
  disabled = false,
  before = css``,
): Promise<ShadowRoot> {
  const el = await mount("<div></div>");
  const root = el.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [before, rowActivateStyles, tableStyles, extra].map(
    (sheet) => sheet.styleSheet!,
  );
  const menu = vi.fn();
  render(
    html`<table>
      <tbody>
        <tr>
          <td>
            ${rowActivate({ label: "Edit: Starters", onClick, disabled, test: "open-c1" })}Starters
          </td>
          <td class="later">Hot</td>
          <td><wt-button data-test="menu" @click=${menu}>Menu</wt-button></td>
        </tr>
        <tr>
          <td>Plain row</td>
          <td class="plain">No button</td>
          <td></td>
        </tr>
      </tbody>
    </table>`,
    root,
  );
  await root.querySelector("wt-button")!.updateComplete;
  return root;
}

const button = (root: ShadowRoot) => root.querySelector<HTMLButtonElement>(".row-activate")!;

function resolved(property: string): string {
  const probe = document.createElement("div");
  probe.style.background = `var(${property})`;
  host.appendChild(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

describe("rowActivate", () => {
  it("draws a labelled button that covers its whole row", async () => {
    const root = await mountTable(() => {});
    const activator = button(root);
    expect(activator.type).toBe("button");
    expect(activator.getAttribute("aria-label")).toBe("Edit: Starters");
    expect(activator.dataset.test).toBe("open-c1");
    expect(activator.textContent).toBe("");
    const row = activator.closest("tr")!.getBoundingClientRect();
    const box = activator.getBoundingClientRect();
    expect([box.left, box.top, box.width, box.height]).toEqual([
      row.left,
      row.top,
      row.width,
      row.height,
    ]);
    const later = root.querySelector(".later")!.getBoundingClientRect();
    expect(root.elementFromPoint(later.right - 6, later.top + later.height / 2)).toBe(activator);
  });

  it("hands the clicked button to the handler as the opener, once", async () => {
    const onClick = vi.fn();
    const root = await mountTable(onClick);
    const later = root.querySelector<HTMLElement>(".later")!;
    const rect = later.getBoundingClientRect();
    await userEvent.click(later, {
      position: { x: rect.width - 6, y: rect.height / 2 },
      force: true,
    });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith(button(root));
  });

  it("keeps the row's own controls above it, so a control's click does not open the row", async () => {
    const onClick = vi.fn();
    const root = await mountTable(onClick);
    const control = root.querySelector<HTMLElement>('[data-test="menu"]')!;
    const rect = control.getBoundingClientRect();
    expect(root.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)).toBe(
      control,
    );
    await userEvent.click(control);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("opens nothing while disabled", async () => {
    const onClick = vi.fn();
    const root = await mountTable(onClick, css``, true);
    expect(button(root).disabled).toBe(true);
    button(root).click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("paints a hovered or focused row with the lifted surface, and only that row", async () => {
    const root = await mountTable(() => {});
    const cell = root.querySelector<HTMLElement>(".later")!;
    const plain = root.querySelector<HTMLElement>(".plain")!;
    const lifted = resolved("--wt-color-surface-lifted");
    expect(getComputedStyle(cell).backgroundColor).not.toBe(lifted);
    await userEvent.hover(cell, { force: true });
    expect(getComputedStyle(cell).backgroundColor).toBe(lifted);
    await userEvent.hover(plain);
    expect(getComputedStyle(cell).backgroundColor).not.toBe(lifted);
    expect(getComputedStyle(plain).backgroundColor).not.toBe(lifted);
    await focusByKeyboard(button(root));
    expect(getComputedStyle(cell).backgroundColor).toBe(lifted);
  });

  it("leaves a row clicked with the pointer unpainted once the pointer leaves it", async () => {
    const root = await mountTable(() => {});
    const cell = root.querySelector<HTMLElement>(".later")!;
    const lifted = resolved("--wt-color-surface-lifted");
    const rect = cell.getBoundingClientRect();
    await userEvent.click(cell, {
      position: { x: rect.width - 6, y: rect.height / 2 },
      force: true,
    });
    expect(root.activeElement).toBe(button(root));
    await userEvent.hover(root.querySelector<HTMLElement>(".plain")!);
    expect(getComputedStyle(cell).backgroundColor).not.toBe(lifted);
    await focusByKeyboard(button(root));
    expect(getComputedStyle(cell).backgroundColor).toBe(lifted);
  });

  it("paints the colour a screen sets through --wt-row-activate-surface, in a style before its own", async () => {
    const root = await mountTable(
      () => {},
      css``,
      false,
      css`
        :host {
          --wt-row-activate-surface: var(--wt-color-bg);
        }
      `,
    );
    const background = resolved("--wt-color-bg");
    expect(background).not.toBe(resolved("--wt-color-surface-lifted"));
    await focusByKeyboard(button(root));
    expect(getComputedStyle(root.querySelector(".later")!).backgroundColor).toBe(background);
  });

  it("draws the focus ring on the button", async () => {
    const root = await mountTable(() => {});
    await focusByKeyboard(button(root));
    const ring = getComputedStyle(button(root));
    expect(ring.outlineStyle).not.toBe("none");
    expect(ring.outlineWidth).not.toBe("0px");
  });

  describe("a sticky cell above the row link", () => {
    async function mountSticky(
      onClick: (opener: HTMLElement) => void,
      disabled = false,
      header = false,
    ) {
      const el = await mount("<div></div>");
      const root = el.attachShadow({ mode: "open" });
      root.adoptedStyleSheets = [
        rowActivateStyles,
        tableStyles,
        css`
          td.pinned {
            position: sticky;
            inset-inline-end: 0;
            background: var(--wt-color-surface);
            padding-block: var(--wt-space-5);
          }
        `,
      ].map((sheet) => sheet.styleSheet!);
      const menu = vi.fn();
      const href = "/items/starters";
      const opener = rowActivate({ label: "Edit: Starters", href, onClick, disabled });
      render(
        html`<table>
          <tbody>
            <tr>
              ${
                header
                  ? html`<th scope="row">${opener}Starters</th>`
                  : html`<td>${opener}Starters</td>`
              }
              <td class="pinned">
                ${pinnedRowLink(href, onClick, { draggable: false, disabled })}
                <wt-button data-test="menu" @click=${menu}>Menu</wt-button>
              </td>
            </tr>
          </tbody>
        </table>`,
        root,
      );
      await root.querySelector("wt-button")!.updateComplete;
      return { root, menu, cell: root.querySelector<HTMLElement>(".pinned")! };
    }

    async function clickBlank(root: ShadowRoot, cell: HTMLElement): Promise<void> {
      const rect = cell.getBoundingClientRect();
      const position = { x: rect.width / 2, y: 3 };
      const pinned = cell.querySelector("a[href]")!;
      expect(root.elementFromPoint(rect.left + position.x, rect.top + position.y)).toBe(pinned);
      await userEvent.click(cell, { position });
    }

    it("opens the row once from the cell's blank space, with the row's main link as the opener", async () => {
      const onClick = vi.fn();
      const { root, cell } = await mountSticky(onClick);
      await clickBlank(root, cell);
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onClick).toHaveBeenCalledWith(root.querySelector("a.row-activate")!);
    });

    it("opens the row from the cell's blank space when the row's main link sits in a row-header cell", async () => {
      const onClick = vi.fn();
      const { root, cell } = await mountSticky(onClick, false, true);
      expect(root.querySelector("a.row-activate")!.parentElement!.tagName).toBe("TH");
      await clickBlank(root, cell);
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onClick).toHaveBeenCalledWith(root.querySelector("a.row-activate")!);
    });

    it("still opens after a slight mouse movement across the pinned link", async () => {
      const onClick = vi.fn();
      const { cell } = await mountSticky(onClick);
      const link = cell.querySelector<HTMLAnchorElement>("a[href]")!;
      expect(link.draggable).toBe(false);
      await userEvent.dragAndDrop(link, link, {
        sourcePosition: { x: 8, y: 3 },
        targetPosition: { x: 20, y: 3 },
      });
      expect(onClick).toHaveBeenCalledOnce();
    });

    it("leaves the cell's own control to its own action", async () => {
      const onClick = vi.fn();
      const { root, menu } = await mountSticky(onClick);
      await userEvent.click(root.querySelector<HTMLElement>('[data-test="menu"]')!);
      expect(menu).toHaveBeenCalledTimes(1);
      expect(onClick).not.toHaveBeenCalled();
    });

    it("opens nothing from the cell while the row is disabled", async () => {
      const onClick = vi.fn();
      const { root, cell } = await mountSticky(onClick, true);
      const link = cell.querySelector("a[href]")!;
      expect(link.getAttribute("aria-disabled")).toBe("true");
      await clickBlank(root, cell);
      expect(link.dispatchEvent(new MouseEvent("auxclick", { button: 1, cancelable: true }))).toBe(
        false,
      );
      expect(onClick).not.toHaveBeenCalled();
    });
  });
});

it.each([false, true])("leaves browser gestures alone (pinned: %s)", async (pinned) => {
  const onClick = vi.fn();
  const el = await mount("<div></div>");
  render(
    html`<table>
      <tbody>
        <tr>
          <td>
            ${
              pinned
                ? pinnedRowLink("/items/starters", onClick)
                : rowActivate({ label: "Edit: Starters", href: "/items/starters", onClick })
            }
          </td>
        </tr>
      </tbody>
    </table>`,
    el,
  );
  const link = el.querySelector<HTMLAnchorElement>("a[href]");
  expect(link?.getAttribute("href")).toBe("/items/starters");
  for (const [type, options] of [
    ["click", { ctrlKey: true }],
    ["click", { metaKey: true }],
    ["click", { shiftKey: true }],
    ["click", { altKey: true }],
    ["auxclick", { button: 1 }],
    ["contextmenu", { button: 2 }],
  ] as const) {
    let leftToBrowser = false;
    el.addEventListener(
      type,
      (event) => {
        leftToBrowser = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link!.dispatchEvent(new MouseEvent(type, { ...options, bubbles: true, cancelable: true }));
    expect(leftToBrowser).toBe(true);
  }
  expect(onClick).not.toHaveBeenCalled();
});

it("keeps a busy row link focusable and blocks both click gestures", async () => {
  const onClick = vi.fn();
  const el = await mount("<div></div>");
  const options = { label: "Edit: Starters", href: "/items/starters", onClick, disabled: true };
  render(rowActivate(options), el);
  const link = el.querySelector<HTMLAnchorElement>("a[href]")!;
  link.focus();
  expect(document.activeElement).toBe(link);
  expect(link.getAttribute("aria-disabled")).toBe("true");
  for (const [type, button] of [
    ["click", 0],
    ["auxclick", 1],
  ] as const) {
    const event = new MouseEvent(type, { button, cancelable: true });
    let blocked = false;
    link.addEventListener(
      type,
      (event) => {
        blocked = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(event);
    expect(blocked).toBe(true);
  }
  expect(onClick).not.toHaveBeenCalled();
});

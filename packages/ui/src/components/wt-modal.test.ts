import { html } from "lit";
import { afterEach, expect, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import { WtModal } from "./wt-modal.js";
import "./wt-form-actions.js";
import "./wt-button.js";
import "./wt-input.js";
import "./wt-combobox.js";
import "./wt-price-input.js";
import "./wt-number-stepper.js";
import "./wt-switch.js";
import "./wt-textarea.js";
import "./wt-data-table.js";
import type { WtDataTable } from "./wt-data-table.js";

afterEach(cleanup);

async function openModal(body = "Printer settings", attributes = "") {
  const modal = (await mount(`<wt-modal heading="Add printer" ${attributes}>
    ${body}
    <wt-form-actions slot="footer">
      <wt-button slot="cancel" variant="secondary">Cancel</wt-button>
      <wt-button>Save</wt-button>
    </wt-form-actions>
  </wt-modal>`)) as WtModal;
  modal.open = true;
  await modal.updateComplete;
  return modal;
}

/** Resolves a length token (or any CSS length) to pixels at the current viewport. */
function px(length: string): number {
  const probe = document.createElement("div");
  probe.style.position = "fixed";
  probe.style.width = length;
  host.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/** One of every shared form field, in the grid a form lays its fields out in. */
const FIELDS = `<div style="display: grid">
  <wt-input label="Name"></wt-input>
  <wt-combobox label="Product"></wt-combobox>
  <wt-price-input label="Price" unit="€"></wt-price-input>
  <wt-number-stepper label="Guests"></wt-number-stepper>
  <wt-switch label="Active"></wt-switch>
  <wt-textarea label="Notes"></wt-textarea>
</div>`;

type TableRow = { id: string; name: string };

async function fieldsIn(root: ParentNode): Promise<HTMLElement[]> {
  const fields = [
    ...root.querySelectorAll<HTMLElement>(
      "wt-input, wt-combobox, wt-price-input, wt-number-stepper, wt-switch, wt-textarea",
    ),
  ];
  for (const field of fields) await (field as WtModal).updateComplete;
  return fields;
}

/** A modal holding every form field, a wide block, a table and a footer row carrying a message. */
async function openForm(attributes = ""): Promise<{ modal: WtModal; fields: HTMLElement[] }> {
  const modal = await openModal(
    `${FIELDS}
    <div data-wide style="height: 1px"></div>
    <wt-data-table aria-label="Rows"></wt-data-table>`,
    attributes,
  );
  const table = modal.querySelector<WtDataTable<TableRow>>("wt-data-table")!;
  table.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
  table.rows = [{ id: "a", name: "Ada" }];
  table.rowKey = (row) => row.id;
  await table.updateComplete;
  const actions = modal.querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
  actions.error = "Correct the highlighted fields to continue.";
  await modal.updateComplete;
  return { modal, fields: await fieldsIn(modal) };
}

/** The width the modal's body gives its content: the body less its inline padding. */
function contentWidth(modal: WtModal): number {
  const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
  const style = getComputedStyle(body);
  return body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}

test("holds every form field and the form's message to the form width on a wide window", async () => {
  await page.viewport(1280, 900);
  const { modal, fields } = await openForm();
  const form = px("var(--wt-form-max-width)");
  expect(contentWidth(modal)).toBeGreaterThan(form);
  for (const field of fields) {
    expect(field.getBoundingClientRect().width, field.localName).toBeCloseTo(form, 0);
  }
  const message = modal.shadowRoot!.querySelector<HTMLElement>(".footer > [data-error]")!;
  expect(message.getBoundingClientRect().width).toBeCloseTo(form, 0);
});

test("leaves wide content, and the footer's actions, the modal's full width on a wide window", async () => {
  await page.viewport(1280, 900);
  const { modal } = await openForm();
  const width = contentWidth(modal);
  expect(modal.querySelector<HTMLElement>("[data-wide]")!.getBoundingClientRect().width).toBe(
    width,
  );
  expect(modal.querySelector("wt-data-table")!.getBoundingClientRect().width).toBe(width);
  expect(modal.querySelector("wt-form-actions")!.getBoundingClientRect().width).toBe(width);
});

test("gives a field the body's whole width on a 390px-wide phone", async () => {
  await page.viewport(390, 844);
  try {
    const { modal, fields } = await openForm();
    const width = contentWidth(modal);
    expect(width).toBeLessThan(px("var(--wt-form-max-width)"));
    for (const field of fields) {
      expect(field.getBoundingClientRect().width, field.localName).toBeCloseTo(width, 0);
    }
  } finally {
    await page.viewport(1280, 900);
  }
});

test.each([
  ['size="compact"', "body"],
  ['size="standard"', "form"],
  ['size="wide"', "form"],
  ["", "form"],
])(
  "bounds every field by the narrower of the form width and the body at 1280px wide (%s)",
  async (size, bound) => {
    await page.viewport(1280, 900);
    const { modal, fields } = await openForm(size);
    const form = px("var(--wt-form-max-width)");
    const content = contentWidth(modal);
    if (bound === "body") expect(content).toBeLessThan(form);
    else expect(content).toBeGreaterThan(form);
    const expected = bound === "body" ? content : form;
    for (const field of fields) {
      expect(field.getBoundingClientRect().width, field.localName).toBeCloseTo(expected, 0);
    }
    const message = modal.shadowRoot!.querySelector<HTMLElement>(".footer > [data-error]")!;
    expect(message.getBoundingClientRect().width).toBeCloseTo(expected, 0);
  },
);

test("holds every field at the form width in a standard modal beside a classic scrollbar", async () => {
  await page.viewport(1280, 900);
  const modal = await openModal(FIELDS, 'size="standard"');
  const fields = await fieldsIn(modal);
  // This headless Chromium hides scrollbars, so the room a classic one takes from the body (a 17px
  // allowance) is stood in as extra end padding.
  const scrollbar = new CSSStyleSheet();
  scrollbar.replaceSync(
    ".body { padding-inline-end: calc(var(--wt-modal-inline-padding) + 17px); }",
  );
  modal.shadowRoot!.adoptedStyleSheets = [...modal.shadowRoot!.adoptedStyleSheets, scrollbar];
  // 672px less a 1px border and 24px of padding each side, less 17px.
  expect(contentWidth(modal)).toBeCloseTo(605, 0);
  const form = px("var(--wt-form-max-width)");
  for (const field of fields) {
    expect(field.getBoundingClientRect().width, field.localName).toBeCloseTo(form, 0);
  }
});

test("leaves a field outside a modal as wide as its container", async () => {
  await page.viewport(1280, 900);
  await mount(FIELDS);
  host.style.width = "1000px";
  const fields = await fieldsIn(host);
  expect(px("var(--wt-form-max-width)")).toBeLessThan(1000);
  for (const field of fields) {
    expect(field.getBoundingClientRect().width, field.localName).toBe(1000);
  }
});

test.each(
  (["mouse", "keyboard"] as const).flatMap((opening) =>
    (["row", "native", "shared"] as const).map((opener) => [opening, opener] as const),
  ),
)(
  "returns row focus without pointer decoration after a typed editor (%s, %s)",
  async (opening, openerKind) => {
    const table = (await mount(
      `<wt-data-table aria-label="Devices"></wt-data-table><wt-modal heading="Edit device"><input aria-label="Device name"><button>Save</button></wt-modal>`,
    )) as WtDataTable<{ id: string; name: string }>;
    const modal = host.querySelector<WtModal>("wt-modal")!;
    table.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    table.rows = [
      { id: "counter", name: "Counter" },
      { id: "bar", name: "Bar" },
    ];
    table.rowKey = (row) => row.id;
    const open = () => {
      modal.open = true;
    };
    table.rowClick = open;
    if (openerKind !== "row")
      table.columns = [
        ...table.columns,
        {
          key: "actions",
          label: "Actions",
          pinned: "end",
          cell: (row) =>
            openerKind === "native"
              ? html`<button data-edit=${row.id} @click=${open}>Edit</button>`
              : html`<wt-button data-edit=${row.id} @click=${open}>Edit</wt-button>`,
        },
      ];
    modal.querySelector("button")!.addEventListener("click", () => {
      modal.open = false;
    });
    host.style.setProperty("--wt-color-surface-lifted", "rgb(30, 40, 50)");
    await table.updateComplete;
    await modal.updateComplete;
    const [first, second] = [
      ...table.shadowRoot!.querySelectorAll<HTMLButtonElement>(".row-activate"),
    ];
    const firstCell = first!.closest("td")!;
    const secondCell = second!.closest("td")!;
    const opener =
      openerKind === "row"
        ? first!
        : table.shadowRoot!.querySelector<HTMLElement>("[data-edit=counter]")!;
    const resting = getComputedStyle(firstCell).backgroundColor;
    expect(resting).not.toBe("rgb(30, 40, 50)");
    if (opening === "mouse") await userEvent.click(opener);
    else {
      await userEvent.keyboard("{Tab}");
      opener.focus();
      await userEvent.keyboard("{Enter}");
    }
    await modal.updateComplete;
    await userEvent.click(modal.querySelector("input")!);
    await userEvent.keyboard("Counter");
    const closed = new Promise((resolve) =>
      modal.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await commands.parkPointer();
    await userEvent.hover(second!);
    await vi.waitFor(() =>
      expect(getComputedStyle(secondCell).backgroundColor).toBe("rgb(30, 40, 50)"),
    );
    expect({
      returnedToOpener: table.shadowRoot!.activeElement === opener,
      openerBackground: getComputedStyle(firstCell).backgroundColor,
      hoveredBackground: getComputedStyle(secondCell).backgroundColor,
    }).toEqual({
      returnedToOpener: true,
      openerBackground: opening === "keyboard" ? "rgb(30, 40, 50)" : resting,
      hoveredBackground: "rgb(30, 40, 50)",
    });
    await userEvent.keyboard("{Tab}");
    expect(table.shadowRoot!.activeElement).toBe(second);
    expect(second!.matches(":focus-visible")).toBe(true);
  },
);

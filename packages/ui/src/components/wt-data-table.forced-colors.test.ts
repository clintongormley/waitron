import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanup,
  elementPixels,
  emulateForcedColours,
  mount,
  tableSearchInput,
} from "../test-helpers.js";
import type { WtDataTable } from "./wt-data-table.js";
import "./wt-data-table.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  sessionStorage.clear();
  await emulateForcedColours(null);
});

type Row = { name: string; parent: string | null; kind: string };
async function table() {
  const wrapper = await mount(
    '<div style="padding: 8px"><wt-data-table aria-label="Menu" style="width: 390px"></wt-data-table></div>',
  );
  const el = wrapper.querySelector<WtDataTable<Row>>("wt-data-table")!;
  el.rows = [
    { name: "Drinks", parent: null, kind: "drink" },
    { name: "Coffee", parent: "Drinks", kind: "drink" },
  ];
  el.rowKey = (row) => row.name;
  el.rowParent = (row) => row.parent;
  el.rowJoinsParent = () => true;
  el.columns = [
    { key: "name", label: "Name", cell: (row) => row.name, searchValue: (row) => row.name },
    {
      key: "kind",
      label: "Kind",
      cell: (row) => row.kind,
      filter: {
        label: "Kind",
        allLabel: "All kinds",
        value: (row) => row.kind,
        options: [{ value: "drink", label: "Drinks" }],
      },
    },
  ];
  el.searchable = true;
  await el.updateComplete;
  await expect.poll(() => el.hasAttribute("stacked-search")).toBe(true);
  return el;
}

test("a filtered heading draws a thick line under its label in forced colours", async () => {
  const el = await table();
  el.chooseFilter("kind", ["drink"]);
  await el.updateComplete;
  const heading = el.shadowRoot!.querySelector('th[part="column-kind"]')!;
  expect(heading.hasAttribute("data-filtered")).toBe(true);
  const labelElement = heading.querySelector<HTMLElement>(".heading-label")!;
  const label = labelElement.getBoundingClientRect();
  const withUnderline = await elementPixels(el.parentElement!);
  labelElement.style.textDecorationLine = "none";
  const withoutUnderline = await elementPixels(el.parentElement!);
  const x = label.left + label.width / 2;
  const rowsBelowLabel = Array.from(
    { length: Math.floor(heading.getBoundingClientRect().bottom - label.bottom) - 1 },
    (_, row) => Math.floor(label.bottom) + row,
  );
  expect(
    rowsBelowLabel.filter((y) => withUnderline(x, y).join() !== withoutUnderline(x, y).join())
      .length,
  ).toBeGreaterThanOrEqual(3);
});

test("the table search keeps a visible keyboard focus border", async () => {
  const el = await table();
  const search = tableSearchInput(el.shadowRoot!);
  const frame = (search.getRootNode() as ShadowRoot).querySelector('[part="field"]')!;
  const secondBorderPixel = async () => {
    const box = frame.getBoundingClientRect();
    const at = await elementPixels(el.parentElement!);
    return at(box.left + 1.5, box.top + box.height / 2);
  };
  const resting = await secondBorderPixel();
  await userEvent.tab();
  search.focus();
  expect(search.matches(":focus-visible")).toBe(true);
  expect(await secondBorderPixel()).not.toEqual(resting);
});

test("a non-clickable joined row keeps its side mark", async () => {
  const el = await table();
  const row = el.shadowRoot!.querySelector('tr[data-row-key="Coffee"]')!.getBoundingClientRect();
  const parent = el.shadowRoot!.querySelector('tr[data-row-key="Drinks"]')!.getBoundingClientRect();
  const at = await elementPixels(el.parentElement!);
  expect(at(row.left + 1, row.top + row.height / 2)).not.toEqual(
    at(parent.left + 1, parent.top + parent.height / 2),
  );
});

test("joined rows keep a side mark and still open from their second cell", async () => {
  const el = await table();
  const opened = vi.fn();
  el.rowClick = opened;
  await el.updateComplete;
  const joined = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="Coffee"]')!;
  const tree = joined.querySelector<HTMLElement>(".tree-cell")!;
  const box = tree.getBoundingClientRect();
  const rowBox = joined.getBoundingClientRect();
  const at = await elementPixels(el.parentElement!);
  expect(at(rowBox.left + 1, box.top + box.height / 2)).not.toEqual(
    at(rowBox.left + 5, box.top + box.height / 2),
  );
  await userEvent.click(joined, {
    position: {
      x: box.left + box.width / 2 - rowBox.left,
      y: box.top + box.height / 2 - rowBox.top,
    },
  });
  const activator = joined.querySelector(".row-activate");
  expect(opened).toHaveBeenCalledExactlyOnceWith(el.rows[1], expect.anything());
  expect(opened.mock.calls[0]![1]).toBe(activator);
  const second = joined.querySelectorAll("td")[1]!.getBoundingClientRect();
  await userEvent.click(joined, {
    position: {
      x: second.left + second.width / 2 - rowBox.left,
      y: second.top + second.height / 2 - rowBox.top,
    },
  });
  expect(opened).toHaveBeenCalledTimes(2);
  expect(opened).toHaveBeenLastCalledWith(el.rows[1], expect.anything());
  expect(opened.mock.calls[1]![1]).toBe(activator);
});

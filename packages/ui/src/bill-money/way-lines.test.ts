import { expect, it, vi } from "vitest";
import { render } from "lit";
import { wayLines } from "./way-lines.js";

const cash = { id: "cash", name: "Cash", detail: "Drawer", most: "12.00", choose: vi.fn() };
const card = { id: "card", name: "Card", detail: "Terminal", most: "7.50", choose: vi.fn() };

it("shows a single available method as text without a choice", () => {
  const root = document.createElement("div");
  render(wayLines([cash], cash.id, "en-GB"), root);
  expect(root.querySelector("p[data-way=cash]")?.textContent).toBe("Cash");
  expect(root.querySelector("wt-choice-tile")).toBeNull();
});

it("names the group and shows the selected method and each limit", () => {
  const root = document.createElement("div");
  render(wayLines([cash, card], card.id, "en-GB"), root);
  expect(root.querySelector("fieldset.choice[data-how]")?.getAttribute("aria-label")).toBe(
    "Refund method",
  );
  const tiles = root.querySelectorAll("wt-choice-tile");
  expect(tiles).toHaveLength(2);
  expect(tiles[0]).toMatchObject({
    label: "Cash",
    hint: "up to €12.00",
    selected: false,
    disabled: false,
  });
  expect(tiles[1]).toMatchObject({ label: "Card", hint: "up to €7.50", selected: true });
  expect(tiles[1]!.querySelector("[slot=detail]")?.textContent).toBe("Terminal");
  tiles[0]!.click();
  expect(cash.choose).toHaveBeenCalledOnce();
});

it("keeps a sole refused method visible with its reason and ignores clicks", () => {
  const root = document.createElement("div");
  render(wayLines([{ ...card, reason: "Unavailable" }], "", "en-GB"), root);
  expect(root.querySelector("[data-way-reason=card]")?.textContent).toBe("Unavailable");
  const tile = root.querySelector("wt-choice-tile")!;
  expect(tile.disabled).toBe(true);
  tile.dispatchEvent(new MouseEvent("click"));
  expect(card.choose).not.toHaveBeenCalled();
});

it("keeps the custom group name and blocks both methods during submission", () => {
  const root = document.createElement("div");
  const choose = vi.fn();
  render(
    wayLines(
      [
        { ...cash, choose },
        { ...card, choose },
      ],
      cash.id,
      "en-GB",
      { busy: true, label: "Return to" },
    ),
    root,
  );
  expect(root.querySelector("fieldset")?.getAttribute("aria-label")).toBe("Return to");
  for (const tile of root.querySelectorAll("wt-choice-tile")) {
    expect(tile.disabled).toBe(true);
    tile.dispatchEvent(new MouseEvent("click"));
  }
  expect(choose).not.toHaveBeenCalled();
});

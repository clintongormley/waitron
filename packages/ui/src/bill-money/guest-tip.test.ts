import { render } from "lit";
import { expect, it, vi } from "vitest";
import { guestTipChoices } from "./guest-tip.js";

function draw(unanswered?: boolean) {
  const host = document.createElement("div");
  const [choose, custom, no] = [vi.fn(), vi.fn(), vi.fn()];
  const pills = { label: "No", choose: no, unanswered };
  const given = [{ customAmount: "Other" }, "30.00", ["5", "10"], null, "en"] as const;
  render(guestTipChoices(...given, choose, custom, null, pills), host);
  return { tiles: [...host.querySelectorAll("wt-choice-tile")], choose, custom, no };
}

it.each([
  [undefined, ["No"]],
  [true, []],
])("with nothing chosen and unanswered %s, shows %j as chosen", (unanswered, chosen) => {
  const { tiles } = draw(unanswered);
  expect(tiles.map(({ label }) => label)).toEqual(["No", "5%", "10%", "Other"]);
  expect(tiles.filter(({ selected }) => selected).map(({ label }) => label)).toEqual(chosen);
});

it("tells No, a rate and Other apart when pressed", () => {
  const { tiles, choose, custom, no } = draw();
  for (const tile of tiles) tile.click();
  expect([no, choose, custom].map(({ mock }) => mock.calls.length)).toEqual([1, 2, 1]);
  expect(choose.mock.calls).toEqual([[5], [10]]);
});

it("shows amounts for the bill and keeps a chosen rate even if the venue no longer offers it", () => {
  const host = document.createElement("div");
  render(
    guestTipChoices({ customAmount: "Other" }, "30.00", ["5"], 10, "en-GB", vi.fn(), vi.fn()),
    host,
  );
  const tiles = [...host.querySelectorAll("wt-choice-tile")];
  expect(
    tiles.map(({ label, hint, selected, disabled, checkPosition }) => [
      label,
      hint,
      selected,
      disabled,
      checkPosition,
    ]),
  ).toEqual([
    ["5%", "€1.50", false, false, "none"],
    ["10%", "€3.00", true, false, "hidden"],
    ["Other", "", false, false, "none"],
  ]);
  for (const tile of tiles) expect(tile).toMatchObject({ variant: "tile", size: "large" });
});

it("keeps Other selected while the bill is unknown and shows its amount once known", () => {
  const host = document.createElement("div");
  function show(total: string | null, amount: string | null) {
    render(
      guestTipChoices({ customAmount: "Other" }, total, ["10"], null, "en-GB", vi.fn(), vi.fn(), {
        amount,
      }),
      host,
    );
    return [...host.querySelectorAll("wt-choice-tile")].map(
      ({ label, hint, selected, disabled }) => [label, hint, selected, disabled],
    );
  }
  expect(show(null, null)).toEqual([
    ["10%", "", false, true],
    ["Other", "", true, true],
  ]);
  expect(show("20.00", "1.75")).toEqual([
    ["10%", "€2.00", false, false],
    ["Other", "€1.75", true, false],
  ]);
});

it.each([5, null])("shows only the chosen phone pill, without amounts, for rate %s", (rate) => {
  const host = document.createElement("div");
  render(
    guestTipChoices(
      { customAmount: "Other" },
      "30.00",
      ["5"],
      rate,
      "en",
      vi.fn(),
      vi.fn(),
      rate === null ? { amount: "1.50" } : null,
      { label: "No", choose: vi.fn() },
    ),
    host,
  );
  const tiles = [...host.querySelectorAll("wt-choice-tile")];
  expect(tiles.filter((tile) => tile.selected).map((tile) => tile.label)).toEqual([
    rate === null ? "Other" : "5%",
  ]);
  for (const tile of tiles)
    expect(tile).toMatchObject({ variant: "pill", size: "default", hint: "" });
});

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

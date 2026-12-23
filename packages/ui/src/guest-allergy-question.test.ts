import { render } from "lit";
import { expect, it, vi, onTestFinished } from "vitest";
import { guestAllergyQuestion } from "./guest-allergy-question.js";

it("marks only the chosen answer and keeps the two actions separate", () => {
  const host = document.createElement("div");
  const no = vi.fn();
  const yes = vi.fn();
  const draw = (answer?: "none" | "allergies") =>
    render(
      guestAllergyQuestion({ none: "None", allergies: "Add allergies", no, yes, answer }),
      host,
    );
  draw();
  const tiles = () => [...host.querySelectorAll("wt-choice-tile")];
  expect(host.querySelector("[data-sheet-start]")).toBeNull();
  expect(host.querySelector("[data-allergy-none]")).toBe(tiles()[0]);
  expect(tiles().map((tile) => tile.label)).toEqual(["None", "Add allergies"]);
  expect(tiles().map((tile) => tile.selected)).toEqual([false, false]);
  tiles()[0]!.click();
  expect(no).toHaveBeenCalledOnce();
  expect(yes).not.toHaveBeenCalled();
  draw("none");
  expect(tiles().map((tile) => tile.selected)).toEqual([true, false]);
  tiles()[1]!.click();
  expect(yes).toHaveBeenCalledOnce();
  draw("allergies");
  expect(tiles().map((tile) => tile.selected)).toEqual([false, true]);
});

it("marks where to return and disables each standalone action independently", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  const actions = { none: "None", allergies: "Add", no: vi.fn(), yes: vi.fn() };
  render(guestAllergyQuestion({ ...actions, returned: true }), host);
  expect(host.querySelectorAll("[data-sheet-start]")).toHaveLength(1);
  expect(host.querySelector("[data-allergy-add][data-sheet-start]")).not.toBeNull();
  for (const disableNone of [true, false]) {
    render(
      guestAllergyQuestion({
        ...actions,
        standalone: true,
        disableNone,
        disableAllergies: !disableNone,
      }),
      host,
    );
    const tiles = [...host.querySelectorAll("wt-choice-tile")];
    expect(tiles.map((tile) => tile.disabled)).toEqual([disableNone, !disableNone]);
    expect([...host.querySelectorAll("[data-sheet-start]")]).toEqual([tiles[0]]);
    expect(host.querySelector("[data-none]")).toBe(tiles[0]);
    expect(host.querySelector("[data-allergies]")).toBe(tiles[1]);
    for (const tile of tiles) {
      expect(tile.size).toBe("large");
      expect(tile.checkPosition).toBe("none");
      await tile.updateComplete;
      tile.shadowRoot!.querySelector("button")!.click();
    }
    expect(actions.no).toHaveBeenCalledTimes(disableNone ? 0 : 1);
    expect(actions.yes).toHaveBeenCalledOnce();
  }
});

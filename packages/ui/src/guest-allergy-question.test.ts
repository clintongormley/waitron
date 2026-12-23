import { render } from "lit";
import { expect, it, vi } from "vitest";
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

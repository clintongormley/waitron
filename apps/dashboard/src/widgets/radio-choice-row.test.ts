import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { renderRadioChoices } from "./radio-choice-row.js";

const container = document.createElement("div");
afterEach(() => render(null, container));

it.each(["", "removed"])("puts the error on the first radio when selection is %j", (selected) => {
  render(
    renderRadioChoices({
      name: "profileId",
      selected,
      choices: [
        { value: "till", label: "Counter", hint: "Till" },
        { value: "pass", label: "Pass", hint: "Kitchen screen" },
      ],
      errorId: "profile-error",
      onChoice: () => {},
    }),
    container,
  );
  const [first, second] = container.querySelectorAll("input");
  expect(container.querySelector(":checked")).toBeNull();
  expect(first?.getAttribute("aria-invalid")).toBe("true");
  expect(first?.getAttribute("aria-describedby")?.split(" ")).toContain("profile-error");
  expect(second?.hasAttribute("aria-invalid")).toBe(false);
});

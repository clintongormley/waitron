import { applyTokens } from "@waitron/ui";
import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { radioChoiceStyles, renderRadioChoices } from "./radio-choice-row.js";

const container = document.createElement("div");
afterEach(() => render(null, container));

it.each(["light", "dark"])("draws the selected radio as a filled ring in %s", (theme) => {
  const host = document.createElement("div");
  host.dataset.theme = theme;
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [radioChoiceStyles.styleSheet!];
  document.body.append(host);
  try {
    render(
      renderRadioChoices({
        name: "profileId",
        selected: "till",
        choices: [
          { value: "till", label: "Counter", hint: "Till" },
          { value: "pass", label: "Pass", hint: "Kitchen screen" },
        ],
        boxed: true,
        onChoice: () => {},
      }),
      root,
    );
    const [checked, unchecked] = root.querySelectorAll("input");
    const selected = getComputedStyle(checked!);
    const other = getComputedStyle(unchecked!);
    expect(selected.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(selected.borderColor).toBe(getComputedStyle(checked!.parentElement!).borderColor);
    expect(checked!.getBoundingClientRect().width).toBeGreaterThan(20);
    expect(Number.parseFloat(selected.borderTopWidth)).toBeGreaterThan(
      Number.parseFloat(other.borderTopWidth),
    );
    expect(other.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  } finally {
    host.remove();
  }
});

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

import { applyTokens } from "@waitron/ui";
import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { radioChoiceStyles, renderRadioChoices } from "./radio-choice-row.js";

const container = document.createElement("div");
const choices = [
  { value: "till", label: "Counter", hint: "Till" },
  { value: "pass", label: "Pass", hint: "Kitchen screen" },
];
afterEach(() => render(null, container));

it.each(["light", "dark"])("draws distinct radio rings in %s", async (theme) => {
  const host = document.createElement("div");
  host.dataset.theme = theme;
  host.style.color = "var(--wt-color-field-line)";
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [radioChoiceStyles.styleSheet!];
  document.body.append(host);
  try {
    const options = { name: "profileId", selected: "till", choices, onChoice: () => {} };
    render(renderRadioChoices(options), root);
    expect(root.querySelector("label")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);

    render(renderRadioChoices({ ...options, boxed: true }), root);
    const [checked, unchecked] = root.querySelectorAll("input");
    const selected = getComputedStyle(checked!);
    const other = getComputedStyle(unchecked!);
    expect(selected.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(selected.borderColor).toBe(getComputedStyle(checked!.parentElement!).borderColor);
    expect(checked!.getBoundingClientRect().width).toBe(20);
    expect(unchecked!.getBoundingClientRect().height).toBe(20);
    expect(selected.borderTopWidth).toBe("6px");
    expect(other.borderTopColor).toBe(getComputedStyle(host).color);
    expect(other.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(Number.parseFloat(other.borderTopWidth)).toBeGreaterThan(0);

    await commands.emulateForcedColors("active");
    expect(getComputedStyle(checked!).appearance).toBe("auto");
  } finally {
    host.remove();
    await commands.emulateForcedColors(null);
  }
});

it.each(["", "removed"])("puts the error on the first radio when selection is %j", (selected) => {
  render(
    renderRadioChoices({
      name: "profileId",
      selected,
      choices,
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

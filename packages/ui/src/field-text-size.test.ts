import { expect, onTestFinished, test } from "vitest";
import { applyTokens } from "./tokens/index.js";
import "./components/wt-combobox.js";
import "./components/wt-input.js";
import "./components/wt-number-stepper.js";
import "./components/wt-price-input.js";
import "./components/wt-textarea.js";

const fields = {
  "wt-input": "input",
  "wt-textarea": "textarea",
  "wt-combobox": "button.field-control",
  "wt-price-input": "input",
  "wt-number-stepper": "input",
} as const;

for (const [tag, selector] of Object.entries(fields)) {
  test(`${tag} draws typed text for the pointer and the venue's body size`, async () => {
    const fixture = document.createElement("div");
    document.body.append(fixture);
    onTestFinished(() => fixture.remove());
    applyTokens(fixture);
    const field = document.createElement(tag as keyof typeof fields);
    fixture.append(field);
    await field.updateComplete;
    const control = field.shadowRoot!.querySelector(selector)!;

    const hasTouch = navigator.maxTouchPoints > 0;
    expect(matchMedia("(pointer: coarse)").matches).toBe(hasTouch);
    expect(matchMedia("(pointer: fine)").matches).toBe(!hasTouch);
    expect(getComputedStyle(control).fontSize).toBe(hasTouch ? "16px" : "14px");

    fixture.style.setProperty("--wt-font-size-md", "18px");
    expect(getComputedStyle(control).fontSize).toBe("18px");
  });
}

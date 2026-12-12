import { afterEach, describe, expect, it } from "vitest";
import { nothing, render } from "lit";
import { applyTokens } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { allergenName } from "@waitron/shared";
import { dietBadgeStyles, extraNutrition } from "./diet-badges.js";
import { tokenColour } from "./test-helpers.js";

const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((host) => host.remove()));

function draw(template: ReturnType<typeof extraNutrition>): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(template, host);
  return host;
}

it("shows an extra's suitability badges alone when it declares no allergens", () => {
  const host = draw(extraNutrition({ suitableFor: ["vegan", "kosher"] }, "allergens-x", "diet-x"));
  expect(host.querySelector('[data-test="allergens-x"]')).toBeNull();
  const diet = host.querySelector('[data-test="diet-x"]')!;
  expect([...diet.querySelectorAll("[data-diet]")].map((b) => b.getAttribute("data-diet"))).toEqual(
    ["vegan", "kosher"],
  );
  expect(diet.textContent).toContain(t("diet.kosher"));
});

it("shows an extra's allergens alone when it declares no suitability", () => {
  const host = draw(extraNutrition({ addAllergens: { milk: {} } }, "allergens-x", "diet-x"));
  expect(host.querySelector('[data-test="diet-x"]')).toBeNull();
  expect(host.querySelector('[data-test="allergens-x"]')!.textContent).toContain(
    allergenName("milk", currentLocale()),
  );
  expect(host.querySelector(".allergen-chip")).not.toBeNull();
  expect(host.querySelector("wt-icon")).toBeNull();
});

it("adds no chrome for an extra declaring neither, ignoring a label outside the four", () => {
  expect(extraNutrition({ suitableFor: ["no_meat"], addAllergens: null }, "a", "d")).toBe(nothing);
});

it("adds no chrome for an extra declaring an empty set of allergens", () => {
  expect(extraNutrition({ addAllergens: {} }, "a", "d")).toBe(nothing);
});

describe.each(["light", "dark"] as const)("diet colours (%s theme)", (theme) => {
  /** Draws inside a shadow root carrying the shared styles, as each host does, and returns the root. */
  function drawStyled(template: ReturnType<typeof extraNutrition>): ShadowRoot {
    const host = document.createElement("div");
    host.setAttribute("data-theme", theme);
    document.body.append(host);
    hosts.push(host);
    applyTokens(host);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [dietBadgeStyles.styleSheet!];
    render(template, root);
    return root;
  }

  it("paints an extra's suitability badge in the success colour", () => {
    const root = drawStyled(extraNutrition({ suitableFor: ["vegan"] }, "allergens-x", "diet-x"));
    const success = tokenColour(root, "--wt-color-success");
    expect(success).not.toBe(tokenColour(root, "--wt-color-text"));
    expect(getComputedStyle(root.querySelector('[data-diet="vegan"]')!).color).toBe(success);
  });
});

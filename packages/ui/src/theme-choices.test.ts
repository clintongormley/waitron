import { adoptStyles, html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { themeChoices, themeLabelsPerLocale } from "./theme-choices.js";
import { choiceGroupStyles } from "./components/choice-group-styles.js";
import type { WtSegmentedControl } from "./components/wt-segmented-control.js";
import type { WtLanguageChooser } from "./components/wt-language-chooser.js";
import "./components/wt-language-chooser.js";
import { applyTokens } from "./tokens/index.js";
import type { ThemeChoice } from "./theme-choice.js";

const labels = { theme: "Tema", light: "Claro", dark: "Oscuro", device: "Según el dispositivo" };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

function mountChoices(
  active: ThemeChoice,
  onPick: (choice: ThemeChoice) => void = () => {},
  reselect?: boolean,
  layout: "group" | "segmented" = "group",
) {
  const host = document.createElement("div");
  host.style.width = "320px";
  document.body.append(host);
  hosts.push(host);
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  adoptStyles(root, [choiceGroupStyles]);
  const options = { active, labels, onPick, shortDeviceLabel: "Dispositivo", reselect, layout };
  render(html`${themeChoices(options)}`, root);
  const bar = root.querySelector<WtSegmentedControl>("wt-segmented-control")!;
  const radios = () => [...bar.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  return { root, bar, radios };
}

it("is a radio group named Theme with a text-only radio for each choice", async () => {
  const { root, bar, radios } = mountChoices("device");
  await bar.updateComplete;
  const group = page.elementLocator(root.host).getByRole("radiogroup", { name: "Tema" });
  await expect.element(group).toBeVisible();
  for (const name of ["Claro", "Oscuro", "Según el dispositivo"])
    await expect.element(group.getByRole("radio", { name, exact: true })).toBeVisible();
  expect(radios().map((b) => b.textContent!.trim())).toEqual(["Claro", "Oscuro", "Dispositivo"]);
  expect(bar.shadowRoot!.querySelector("wt-icon")).toBeNull();
  expect(root.querySelector("[aria-pressed]")).toBeNull();
});

it.each(["light", "dark", "device"] as const)("checks %s alone", async (active) => {
  const { bar, radios } = mountChoices(active);
  await bar.updateComplete;
  expect(radios().map((b) => b.getAttribute("aria-checked"))).toEqual(
    ["light", "dark", "device"].map((choice) => String(choice === active)),
  );
});

it("hands one pick to onPick per click and changes nothing itself", async () => {
  const onPick = vi.fn();
  const { bar, radios } = mountChoices("device", onPick);
  await bar.updateComplete;
  radios()[1]!.click();
  expect(onPick).toHaveBeenCalledExactlyOnceWith("dark", bar);
  await bar.updateComplete;
  expect(radios()[2]!.getAttribute("aria-checked")).toBe("true");
  radios()[2]!.click();
  expect(onPick).toHaveBeenCalledOnce();
});

it("moves with the arrow keys and commits one pick on Enter", async () => {
  const onPick = vi.fn();
  const { bar, radios } = mountChoices("device", onPick);
  await bar.updateComplete;
  bar.focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(bar.focusedOption).toBe("dark");
  expect(onPick).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(onPick).toHaveBeenCalledExactlyOnceWith("dark", bar);
  expect(radios()[1]!.matches(":focus")).toBe(true);
});

it("with reselect, hands the checked choice to onPick once on a click, on Enter and on Space", async () => {
  const onPick = vi.fn();
  const { bar, radios } = mountChoices("device", onPick, true);
  await bar.updateComplete;
  radios()[2]!.click();
  expect(onPick).toHaveBeenCalledExactlyOnceWith("device", bar);
  radios()[2]!.focus();
  await userEvent.keyboard("{Enter}");
  expect(onPick).toHaveBeenCalledTimes(2);
  await userEvent.keyboard(" ");
  expect(onPick).toHaveBeenCalledTimes(3);
  expect(onPick.mock.calls.every(([choice]) => choice === "device")).toBe(true);
  await userEvent.keyboard("{ArrowLeft}");
  expect(bar.focusedOption).toBe("dark");
  expect(onPick).toHaveBeenCalledTimes(3);
  expect(radios().map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
});

it("in group layout, names the bar muted and small and ends it where the language chooser's group ends its own, with no line under it", async () => {
  const { root, bar } = mountChoices("device");
  const language = document.createElement("wt-language-chooser") as WtLanguageChooser;
  Object.assign(language, { layout: "group", label: "Idioma", active: "es-ES" });
  root.append(language);
  await bar.updateComplete;
  await vi.waitFor(() =>
    expect(language.shadowRoot!.querySelector("wt-segmented-control")?.options).toHaveLength(2),
  );
  const look = (label: HTMLElement, control: Element) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const style = getComputedStyle(label);
    return {
      fontSize: style.fontSize,
      color: style.color,
      left: range.getBoundingClientRect().left,
      end: control.shadowRoot!.querySelector('[role="radiogroup"]')!.getBoundingClientRect().right,
      hidden: label.getAttribute("aria-hidden"),
    };
  };
  const row = root.querySelector<HTMLElement>("[data-test=theme-row]")!;
  const themeLook = look(row.querySelector(".choice-group-label")!, bar);
  expect(themeLook).toEqual(
    look(
      language.shadowRoot!.querySelector(".choice-group-label")!,
      language.shadowRoot!.querySelector("wt-segmented-control")!,
    ),
  );
  const tokens = document.createElement("span");
  tokens.style.cssText = "font-size: var(--wt-font-size-sm); color: var(--wt-color-text-muted)";
  root.append(tokens);
  expect([themeLook.fontSize, themeLook.color]).toEqual([
    getComputedStyle(tokens).fontSize,
    getComputedStyle(tokens).color,
  ]);
  expect(row.textContent!.trim()).toBe("Tema");
  expect(getComputedStyle(row).borderBlockEndWidth).toBe("0px");
});

it("in segmented layout, is a menu row labelled Theme with its line under it", async () => {
  const { root, bar } = mountChoices("device", undefined, undefined, "segmented");
  await bar.updateComplete;
  const row = root.querySelector("wt-menu-row[data-test=theme-row]")!;
  expect(row.getAttribute("label")).toBe("Tema");
  expect(row.hasAttribute("divider")).toBe(true);
  expect(bar.parentElement).toBe(row);
});

it("themeLabelsPerLocale hands back the same labels until the language changes", () => {
  const build = vi.fn(() => ({ ...labels }));
  const labelsFor = themeLabelsPerLocale(build);
  const spanish = labelsFor("es-ES");
  expect(labelsFor("es-ES")).toBe(spanish);
  expect(build).toHaveBeenCalledOnce();
  const english = labelsFor("en-GB");
  expect(english).not.toBe(spanish);
  expect(labelsFor("en-GB")).toBe(english);
  expect(build).toHaveBeenCalledTimes(2);
});

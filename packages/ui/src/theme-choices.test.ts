import { html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { themeChoices, themeLabelsPerLocale } from "./theme-choices.js";
import type { WtSegmentedControl } from "./components/wt-segmented-control.js";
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
) {
  const host = document.createElement("div");
  host.style.width = "320px";
  document.body.append(host);
  hosts.push(host);
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  const options = { active, labels, onPick, shortDeviceLabel: "Dispositivo", reselect };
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

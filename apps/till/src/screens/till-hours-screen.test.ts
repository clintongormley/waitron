import { catalogues } from "../i18n/strings.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountWidget, cleanupWidgets } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { hoursView } from "../../test/hours-fixtures.js";
import { hoursViewGalician } from "@waitron/workforce/hours-strings";
import { galicianHoursAndDrawer } from "../i18n/strings/hours-and-drawer.js";
import type { TillHoursScreen } from "./till-hours-screen.js";
const modules = import.meta.glob<typeof import("./till-hours-screen.js")>("./till-hours-screen.ts");
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
async function mount(props: Partial<TillHoursScreen> = {}) {
  const load = modules["./till-hours-screen.ts"];
  expect(load, "My hours screen").toBeTypeOf("function");
  await load!();
  setLocale("en-GB");
  return mountWidget<TillHoursScreen>("till-hours-screen", {
    view: hoursView(),
    ...props,
  });
}
it("loading and refusal states expose Retry without rendering a raw code or enabling stale actions", async () => {
  const { el } = await mount({ view: null, reading: true, firstRead: "placeholder" });
  expect(el.shadowRoot!.querySelector("[aria-busy=true] wt-placeholder")).not.toBeNull();
  el.reading = false;
  el.error = "Hours could not be loaded.";
  await el.updateComplete;
  const notice = el.shadowRoot!.querySelector(".first-read-notice");
  expect(notice?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "Hours could not be loaded.",
  );
  expect(notice?.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-prompt-action]")).toBeNull();
});
it("the first read's Retry asks for the hours again", async () => {
  const { el } = await mount({ view: null, reading: true, firstRead: "box-unreachable" });
  const refresh = vi.fn();
  el.addEventListener("hours-refresh", refresh);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  expect(refresh).toHaveBeenCalledOnce();
});
it("a keyboard Try again on the first read hands focus to the top bar once the hours load", async () => {
  const { el } = await mount({ view: null, reading: true, firstRead: "unreachable" });
  el.retryRead = async () => {
    await Promise.resolve();
    Object.assign(el, { view: hoursView(), reading: false, firstRead: "quiet" });
  };
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  const bar = el.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(bar));
});
it.each(["ca-ES", "ca-ES-valencia"])("localises the first-read Retry in %s", async (locale) => {
  const { el } = await mount({ view: null, reading: true, firstRead: "unreachable" });
  setLocale(locale);
  await el.updateComplete;
  const retry = () => el.shadowRoot!.querySelector("[data-first-read-retry]")?.textContent?.trim();
  expect(retry()).toBe("Torna-ho a provar");
  el.visitLocale = "en-GB";
  await el.updateComplete;
  expect(retry()).toBe("Try again");
});
it.each([
  ["ca-ES", "Les meves hores", "Enrere", "Setmana"],
  ["ca-ES-valencia", "Les meues hores", "Arrere", "Setmana"],
  [
    "eu-ES",
    catalogues["eu-ES"]["hours.mine"]!,
    catalogues["eu-ES"]["hours.back"]!,
    catalogues["eu-ES"]["hours.week"]!,
  ],
  [
    "gl-ES",
    hoursViewGalician["hours.mine"],
    galicianHoursAndDrawer["hours.back"],
    hoursViewGalician["hours.week"],
  ],
])(
  "shows the hours heading, Back and period choices in %s",
  async (locale, heading, back, week) => {
    const { el } = await mount();
    setLocale(locale);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-top-bar")?.heading).toBe(heading);
    expect(root.querySelector("wt-top-bar")?.backLabel).toBe(back);
    expect(root.querySelector("wt-segmented-control")?.options.map(({ label }) => label)).toEqual([
      week,
      locale === "eu-ES" ? catalogues["eu-ES"]["hours.month"] : "Mes",
    ]);
  },
);

it("disables a day while attendance is blocked and keeps Back available", async () => {
  const { el, host } = await mount({ blocked: true });
  const root = el.shadowRoot!;
  expect(root.querySelector<HTMLButtonElement>("[data-fix]")!.disabled).toBe(true);
  expect(root.querySelector("wt-top-bar")?.heading).toBe("My hours");
  const back = vi.fn();
  host.addEventListener("back", back);
  await userEvent.click(root.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!);
  expect(back).toHaveBeenCalledTimes(1);
});

it("Back pressed after the screen has gone sends no back event", async () => {
  const { el } = await mount();
  const seen = vi.fn();
  el.addEventListener("back", seen);
  const back = el.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!;
  el.remove();
  back.click();
  expect(seen).not.toHaveBeenCalled();
});

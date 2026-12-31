import { render, type TemplateResult } from "lit";
import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { BookingProfile } from "../../online/profile.js";

const initial = currentLocale();
const host = document.createElement("div");
afterEach(() => {
  render(null, host);
  host.remove();
  setLocale(initial);
});

async function show(view: TemplateResult) {
  document.body.append(host);
  render(view, host);
  await Promise.resolve();
}

function select(value: string) {
  const segments = host.querySelectorAll("wt-segmented-control");
  const button = Array.from(segments)
    .map((s) => s.shadowRoot!.querySelector<HTMLButtonElement>(`button[value="${value}"]`))
    .find(Boolean);
  expect(button, value).toBeDefined();
  button!.click();
}

it("keeps the two reasons for staff approval independent, and removes both for Always", async () => {
  setLocale("en");
  const { acceptSection } = await import("./accept-section.js");
  let answer: BookingProfile["accept"] = { kind: "never" };
  const draw = () =>
    show(
      acceptSection(answer, false, (next) => {
        answer = next;
      }),
    );
  await draw();
  expect(host.querySelector("wt-number-stepper")).toBeNull();
  select("sometimes");
  await draw();
  const fields = host.querySelectorAll("wt-number-stepper");
  expect(Array.from(fields, (f) => f.placeholder)).toEqual(["Off", "Off"]);
  fields[0]!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await draw();
  expect(answer).toEqual({ kind: "sometimes", partiesOver: 1, lessThanHours: null });
  fields[1]!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await draw();
  fields[0]!.shadowRoot!.querySelector("button")!.click();
  expect(answer).toEqual({ kind: "sometimes", partiesOver: null, lessThanHours: 1 });
  select("always");
  await draw();
  expect(answer).toEqual({ kind: "always" });
  expect(host.querySelector("wt-number-stepper")).toBeNull();
});

it("replaces interval, stay and guest cap with editable sittings", async () => {
  setLocale("en");
  const { arrivalTimesSection } = await import("./arrival-times-section.js");
  let answer: BookingProfile["arrivals"] = {
    kind: "any",
    everyMinutes: 30,
    keptMinutes: 120,
    guestsPerTime: null,
  };
  const draw = () =>
    show(
      arrivalTimesSection(answer, false, (next) => {
        answer = next;
      }),
    );
  await draw();
  select("15");
  await draw();
  await chooseOption(host.querySelector("wt-combobox")!, "105");
  await draw();
  host.querySelector("wt-number-stepper")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  expect(answer).toEqual({ kind: "any", everyMinutes: 15, keptMinutes: 105, guestsPerTime: 1 });
  select("sittings");
  await draw();
  expect(host.textContent).toContain("A table is kept until the next sitting.");
  expect(host.querySelectorAll("wt-segmented-control")).toHaveLength(1);
  expect(host.querySelector("wt-number-stepper,wt-combobox")).toBeNull();
  const time = host.querySelector("wt-input")!;
  expect(time.step).toBe(900);
  const input = time.shadowRoot!.querySelector("input")!;
  input.value = "13:30";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await draw();
  host.querySelector<HTMLElement>("[data-add]")!.click();
  await draw();
  expect(answer).toEqual({ kind: "sittings", times: ["13:30", ""] });
  host.querySelector<HTMLElement>("[data-remove]")!.click();
  await draw();
  expect(answer).toEqual({ kind: "sittings", times: [""] });
  select("any");
  expect(answer).toEqual({ kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null });
});

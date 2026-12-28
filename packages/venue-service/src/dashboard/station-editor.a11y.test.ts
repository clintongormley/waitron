import { EMPTY_REQUIRED } from "@waitron/ui";
import { page } from "vitest/browser";
import { afterEach, describe, expect, test } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { StationEditor } from "./station-editor.js";
import "./station-editor.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe.each(["light", "dark"] as const)("Station editor (%s)", (theme) => {
  test.each([
    "editable",
    "sections open",
    "read-out",
    "refusals",
    "timing refused",
    "timing invalid",
    "colour refused",
    "colour popup",
    "moved slips print",
    "moved slips don't print",
    "waits for the pass",
    "when closed refused",
  ])("%s", async (state) => {
    setLocale("en");
    const el = (await mountThemed(
      "<prep-station-editor></prep-station-editor>",
      theme,
    )) as StationEditor;
    el.station = {
      id: "grill",
      name: "Grill",
      colour: "orange",
      active: true,
      showsRestOfOrder: true,
      printMovedSlips: state !== "moved slips don't print",
      ticketGrouping: state === "moved slips don't print" ? "separate" : "combined",
      printHeldWork: state === "moved slips don't print",
      waitsForPass: state === "waits for the pass",
      bumpMode: "ticket",
      changesAfterSending: "held",
      isDefault: false,
      whenClosedSendsTo: state === "when closed refused" ? "bar" : null,
      printerIds: ["epson"],
      warmAfterMinutes: 3,
      overdueAfterMinutes: 5,
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 3,
    };
    el.printers = [
      { id: "epson", name: "Epson", paperWidth: "80mm" },
      { id: "pass", name: "Pass printer", paperWidth: "80mm" },
    ];
    el.stations = [
      { id: "grill", name: "Grill", colour: "orange" },
      { id: "bar", name: "Bar", colour: "blue" },
      { id: "pizza", name: "Pizza oven", colour: "orange" },
    ];
    el.canManagePrinters = state !== "read-out";
    el.open = true;
    await el.updateComplete;
    if (state === "sections open") {
      const sections = [...el.shadowRoot!.querySelectorAll("wt-disclosure")];
      expect(sections).toHaveLength(3);
      for (const section of sections) {
        section.open = true;
        await section.whenSettled();
      }
    }
    if (state === "refusals") {
      el.shadowRoot!.querySelector("wt-input[name=stationName]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "" } }),
      );
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
      el.refusal = { code: "printer.not_found", params: { printerId: "pass" } };
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.error,
      ).toBe(EMPTY_REQUIRED);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          "wt-combobox[name=printerIds]",
        )!.error,
      ).toBe("One or more selected printers cannot be assigned.");
    }
    const timing = (name: string) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
        `wt-number-stepper[name=${name}]`,
      )!;
    if (state === "timing refused") {
      timing("warmAfterMinutes").dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "4" } }),
      );
      el.refusal = {
        code: "station.thresholds_invalid",
        params: { field: "overdueAfterMinutes" },
      };
      await el.updateComplete;
      expect(timing("overdueAfterMinutes").error).toBe(
        "Use whole minutes with Late < Overdue < Forgotten.",
      );
    }
    if (state === "timing invalid") {
      timing("warmAfterMinutes").dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "0" } }),
      );
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-station-edit]")!.click();
      await el.updateComplete;
      expect(timing("warmAfterMinutes").error).toBe(
        "Use whole minutes with Late < Overdue < Forgotten.",
      );
    }
    if (state === "colour refused") {
      el.refusal = { code: "management.request_invalid", params: { field: "colour" } };
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
          "wt-colour-chooser[name=colour]",
        )!.error,
      ).toBe("Choose one of these colours.");
    }
    if (state === "colour popup") {
      const chooser = el.shadowRoot!.querySelector("wt-colour-chooser")!;
      await chooser.updateComplete;
      chooser.show();
      expect(chooser.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    }
    if (state.startsWith("moved slips")) {
      const moved = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        "wt-switch[name=printMovedSlips]",
      )!;
      const printing = state === "moved slips print";
      const tickets = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        "wt-disclosure[data-test=tickets]",
      )!;
      tickets.open = true;
      await tickets.whenSettled();
      expect(moved.checkVisibility()).toBe(true);
      expect(moved.checked).toBe(printing);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
          "wt-segmented-control[name=ticketGrouping]",
        )!.value,
      ).toBe(printing ? "combined" : "separate");
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "wt-switch[name=printHeldWork]",
        )!.checked,
      ).toBe(!printing);
    }
    if (state === "when closed refused") {
      el.refusal = { code: "station.destination_invalid", params: { reason: "inactive" } };
      await el.updateComplete;
      const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        "wt-combobox[name=whenClosedSendsTo]",
      )!;
      expect([field.value, field.error]).toEqual(["bar", "Choose another active station."]);
    }
    if (state === "waits for the pass")
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "wt-switch[name=waitsForPass]",
        )!.checked,
      ).toBe(true);
    for (const name of [
      "warmAfterMinutes",
      "overdueAfterMinutes",
      "forgottenAfterMinutes",
      "readyWarningAfterMinutes",
    ]) {
      await timing(name).updateComplete;
      const root = timing(name).shadowRoot!;
      const input = root.querySelector("input")!;
      const description = (input.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => root.getElementById(id)?.textContent ?? "");
      expect(description.filter((text) => text !== "")).toEqual(
        timing(name).error ? ["min", timing(name).error] : ["min"],
      );
      const group = timing(name).closest("fieldset")!;
      expect(group.hasAttribute("aria-describedby")).toBe(false);
      expect(el.shadowRoot!.getElementById("timing-inheritance")).toBeNull();
      expect(timing(name).required).toBe(true);
    }
    const section = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
      '[data-test="station-screen"]',
    )!;
    if (section.open)
      expect(page.getByRole("group", { name: "Late flags (minutes)" }).element()).toBe(
        timing("warmAfterMinutes").closest("fieldset"),
      );
    await expectNoA11yViolations(host);
  });
});

import { html, render } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AdjustmentReason } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import {
  type FewWordsStepView,
  type ReasonStepView,
  fewWordsStep,
  fewWordsStyles,
  reasonStep,
  reasonStepHeading,
} from "./reason-steps.js";
import "@waitron/ui/src/components/wt-step-sheet.js";

beforeEach(() => setLocale("es-ES"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (id: string, name: string, noteRequired = false): AdjustmentReason => ({
  id,
  name,
  actions: ["cancel"],
  noteRequired,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
});

describe.each(["light", "dark"] as const)("Reason steps accessibility (%s)", (theme) => {
  async function draw(heading: string, rows: unknown): Promise<HTMLElement> {
    const { host } = await mountWidget<HTMLDivElement>("div", {}, theme);
    const style = document.createElement("style");
    style.textContent = fewWordsStyles.cssText;
    host.append(style);
    const slot = document.createElement("div");
    host.append(slot);
    render(
      html`<wt-step-sheet open heading=${heading} back-label="Empezado, no se cobra · 2 Croquetas"
        >${rows}</wt-step-sheet
      >`,
      slot,
    );
    await slot.querySelector("wt-step-sheet")!.updateComplete;
    return host;
  }
  const view = (over: Partial<ReasonStepView> = {}): ReasonStepView => ({
    reasons: [reason("house", "Casa"), reason("other", "Otro", true)],
    loading: false,
    need: "optional",
    sending: null,
    pick: () => {},
    retry: () => {},
    ...over,
  });

  it.each([
    ["required, listed", { need: "required" as const }],
    ["required, empty", { need: "required" as const, reasons: [] }],
    ["optional, listed", {}],
    ["optional, loading", { reasons: null, loading: true }],
    ["optional, failed to load", { reasons: null }],
    ["a row being sent", { sending: { reasonId: "house" } }],
  ])("has no violations on the reason step: %s", async (_name, over) => {
    const step = view(over);
    await expectNoA11yViolations(await draw(reasonStepHeading(step.need), reasonStep(step)));
  });

  it.each<[string, Partial<FewWordsStepView>]>([
    ["busy", { busy: true }],
    ["not busy", {}],
    ["with the note refused", { note: "", error: t("adjust.note_required") }],
  ])("has no violations on the few-words step: %s", async (_name, over) => {
    const host = await draw(
      t("cancel.few_words"),
      fewWordsStep({
        note: "quemado",
        confirm: "Cancelar 2 Croquetas",
        busy: false,
        refusal: "",
        error: "",
        attempted: false,
        missing: () => {},
        input: () => {},
        send: () => {},
        ...over,
      }),
    );
    expect(host.querySelector("wt-input")!.error).toBe(over.error ?? "");
    await expectNoA11yViolations(host);
  });
});

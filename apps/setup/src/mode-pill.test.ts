import { render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import { modePill } from "./mode-pill.js";
import "./screens/done-screen.js";
import "./screens/provisioning-screen.js";
import "./screens/review-screen.js";
import type { SetupApi } from "./api/client.js";

afterEach(() => {
  setLocale("en-GB");
  cleanupWidgets();
});

function rendered(mode: string | undefined): HTMLElement {
  const container = document.createElement("div");
  render(modePill(mode, "some-pill"), container);
  return container.firstElementChild as HTMLElement;
}

async function pillOf(tag: string, props: object, testId: string): Promise<HTMLElement> {
  const { el } = await mountWidget<HTMLElement>(tag, props);
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${testId}]`)!;
}

const badge = (pill: HTMLElement & { tone?: string }) => [pill.localName, pill.tone];

describe("the mode pill", () => {
  it("is the same status badge on the review, provisioning and done screens", async () => {
    const review = await pillOf("setup-review-screen", { draft: { mode: "live" } }, "mode-badge");
    const provisioning = await pillOf(
      "setup-provisioning-screen",
      { onboardingIntent: "live" },
      "mode-indicator",
    );
    const done = await pillOf(
      "setup-done-screen",
      {
        api: { getStatus: () => new Promise(() => {}) } as unknown as SetupApi,
        startDelayMs: 0,
        onboardingIntent: "live",
      },
      "mode-indicator",
    );
    expect([review, provisioning, done].map(badge)).toEqual(
      Array(3).fill(["wt-lozenge", "success"]),
    );
  });
});

describe("modePill", () => {
  it.each([
    [undefined, "neutral"],
    ["demo", "neutral"],
    ["prepare", "neutral"],
    ["live", "success"],
    ["not-live", "neutral"],
    ["someday", "neutral"],
  ] as const)("draws the mode %s as one status badge in the %s tone", (mode, tone) => {
    const pill = rendered(mode) as HTMLElement & { tone?: string };
    expect([pill.localName, pill.tone, pill.dataset.test]).toEqual([
      "wt-lozenge",
      tone,
      "some-pill",
    ]);
  });

  it.each([
    [undefined, "—", "—"],
    ["demo", "Demo", "Demostración"],
    ["prepare", "Preparation", "Preparación"],
    ["live", "Live", "En vivo"],
    ["someday", "someday", "someday"],
    ["toString", "toString", "toString"],
  ] as const)("names the mode %s as %s, and in Spanish as %s", (mode, english, spanish) => {
    expect(rendered(mode).textContent).toBe(english);
    setLocale("es-ES");
    expect(rendered(mode).textContent).toBe(spanish);
  });

  it("names the mode not-live as Preparation or demo, and in Spanish in the catalogue's words", () => {
    expect(rendered("not-live").textContent).toBe("Preparation or demo");
    const spanish = t("mode_pill.not_live", "es-ES");
    expect(spanish).not.toBe("Preparation or demo");
    setLocale("es-ES");
    expect(rendered("not-live").textContent).toBe(spanish);
  });
});

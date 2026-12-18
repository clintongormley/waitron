import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { SetupFiscalTestScreen } from "./fiscal-test-screen.js";

afterEach(cleanupWidgets);

describe("SetupFiscalTestScreen", () => {
  it("explains the AEAT test submission and requests it explicitly", async () => {
    const { el, host } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {});
    const requested = vi.fn();
    host.addEventListener("fiscal-test-requested", requested);
    expect(el.shadowRoot!.textContent).toContain("AEAT test service");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=run]")!.click();
    expect(requested).toHaveBeenCalledOnce();
  });

  it("only offers Continue after an accepted submission", async () => {
    const pending = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "uncertain",
    });
    expect(pending.el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
    expect(
      pending.el.shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)")?.textContent,
    ).toBe("The result is uncertain.");
    const accepted = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "accepted",
    });
    expect(accepted.el.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull();
  });

  it("continues to review after an accepted submission", async () => {
    const { el, host } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "accepted",
    });
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "review",
    ]);
  });

  it("steps back to the certificate screen", async () => {
    const { el, host } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {});
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    el.shadowRoot!.querySelector<HTMLElement>(".actions wt-button[variant=ghost]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "cert",
    ]);
  });

  it("says AEAT did not accept the certificate in place of the general refusal", async () => {
    const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "rejected",
      rejections: [{ code: "fiscal.certificate_not_accepted", message: null }],
    });
    const alert = el.shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)");
    expect(alert?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "AEAT did not accept this certificate.",
    );
  });

  it("announces a request failure when there is no AEAT result", async () => {
    const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      errorMessage: "The fiscal test could not be started.",
    });
    const alert = el.shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)");
    expect(alert?.textContent).toBe("The fiscal test could not be started.");
  });
});

describe("SetupFiscalTestScreen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("explains the test and its outcome in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "rejected",
    });
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe("Comprueba la preparación fiscal");
    expect(el.shadowRoot!.textContent).toContain("servicio de pruebas de la AEAT");
    expect(
      el.shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)")?.textContent?.trim(),
    ).toBe("La AEAT ha rechazado el envío de prueba.");
    expect(el.shadowRoot!.querySelector("[data-test=run]")?.textContent).toBe(
      "Hacer la prueba fiscal",
    );
  });

  it("says in Spanish that AEAT did not accept the certificate", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      status: "rejected",
      rejections: [{ code: "fiscal.certificate_not_accepted", message: null }],
    });
    expect(
      el
        .shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)")
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe("La AEAT no ha aceptado este certificado.");
  });

  it("switches language live", async () => {
    const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
      running: true,
    });
    setLocale("es-ES");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=run]")?.textContent).toBe(
      "Haciendo la prueba…",
    );
  });
});

it("shows the saved rejection as text and keeps the retry available", async () => {
  const { el } = await mountWidget<SetupFiscalTestScreen>("setup-fiscal-test-screen", {
    status: "rejected",
    rejections: [{ code: "1161", message: "Importe <total> incorrecto" }],
  });
  const alert = el.shadowRoot!.querySelector("[data-error][role=alert]:has(+ .actions)");
  expect(alert?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "AEAT rejected the test submission. 1161: Importe <total> incorrecto",
  );
  expect(alert?.textContent).toContain("1161");
  expect(alert?.textContent).toContain("Importe <total> incorrecto");
  expect(alert?.querySelector("total")).toBeNull();
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=run]")!.disabled,
  ).toBe(false);
  expect(el.shadowRoot!.textContent).toContain("does not prove the registered name matches");
});

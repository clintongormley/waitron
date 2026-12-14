import { afterEach, describe, expect, it } from "vitest";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";

const observationKey = 'waitron.invoiceEvidence.v1:["B12345674","production","A-0CNNY"]';
const observation = {
  taxpayerId: "B12345674",
  environment: "production",
  series: "A-0CNNY",
  invoiceNumber: "A-0CNNY/9007199254740993",
  issuedDate: "2026-10-16",
  recordEvidence: "A".repeat(64),
};
const hosts: HTMLElement[] = [];
afterEach(() => {
  localStorage.removeItem(observationKey);
  hosts.splice(0).forEach((host) => host.remove());
});
async function evidence(
  context: { locale: string; taxId: string; environment: "production" | "preproduction" } = {
    locale: "en",
    taxId: "B12345674",
    environment: "production",
  },
) {
  const el = FISCAL_SETUP.createRecoveryEvidence!(context);
  if (el === null) return null;
  const host = document.createElement("main");
  document.body.append(host);
  hosts.push(host);
  host.append(el);
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  return el;
}

describe("invoices seen on this device", () => {
  it("answers null when this browser kept no invoices", async () => {
    expect(await evidence()).toBeNull();
    localStorage.setItem(observationKey, JSON.stringify(observation));
    expect(await evidence({ locale: "en", taxId: "OTHER", environment: "production" })).toBeNull();
    expect(
      await evidence({ locale: "en", taxId: "B12345674", environment: "preproduction" }),
    ).toBeNull();
    localStorage.setItem(observationKey, "{");
    expect(await evidence()).toBeNull();
  });

  it("lists the invoices this browser kept, with nothing to fill in", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    const report = (await evidence())!.querySelector("[data-test=device-invoices]");
    expect(report).not.toBeNull();
    expect(report!.textContent).toContain("A-0CNNY/9007199254740993");
    expect(report!.textContent).toContain("2026-10-16");
    expect(report!.textContent).toContain("A".repeat(64));
    expect(report!.textContent).toContain("Invoices seen on this device");
    expect(report!.textContent).toContain("The list may be incomplete");
    expect(report!.querySelectorAll("input, wt-input, wt-select, button, wt-button")).toHaveLength(
      0,
    );
  });

  it("speaks the page's language", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    const el = await evidence({ locale: "es", taxId: "B12345674", environment: "production" });
    expect(el!.textContent).toContain("Facturas vistas en este dispositivo");
    expect(el!.textContent).toContain("La lista puede estar incompleta.");
  });
});

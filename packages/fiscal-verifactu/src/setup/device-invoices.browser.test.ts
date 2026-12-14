import { afterEach, describe, expect, it } from "vitest";
import type { LitElement } from "lit";
import { applyTokens } from "@waitron/ui";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import {
  binding,
  deviceInvoices,
  fakeBox,
  observation,
  observationKey,
  selection,
} from "../testing/recovery-hour-fixtures.js";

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
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  host.append(el);
  await (el as LitElement).updateComplete;
  return el as LitElement;
}
const report = (el: LitElement) => el.shadowRoot!.querySelector("[data-test=device-invoices]");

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
    const list = report((await evidence())!);
    expect(list).not.toBeNull();
    expect(list!.textContent).toContain("A-0CNNY/9007199254740993");
    expect(list!.textContent).toContain("2026-10-16");
    expect(list!.textContent).toContain("A".repeat(64));
    expect(list!.textContent).toContain("Invoices seen on this device");
    expect(list!.textContent).toContain("The list may be incomplete");
    expect(list!.textContent).not.toContain("Recovery still uses new invoice series");
    expect(list!.textContent).not.toContain("invoice series");
    expect(list!.querySelectorAll("input, wt-input, wt-select, button, wt-button")).toHaveLength(0);
  });

  it("draws the invoices read when it was made, not what the browser keeps later", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    const el = FISCAL_SETUP.createRecoveryEvidence!({
      locale: "en",
      taxId: "B12345674",
      environment: "production",
    })!;
    localStorage.setItem(
      observationKey,
      JSON.stringify({ ...observation, invoiceNumber: "A-0CNNY/9007199254740994" }),
    );
    const host = document.createElement("main");
    document.body.append(host);
    hosts.push(host);
    host.append(el);
    await (el as LitElement).updateComplete;
    const listed = [...report(el as LitElement)!.querySelectorAll("dt")].map((dt) =>
      dt.textContent!.trim(),
    );
    expect(listed).toEqual(["A-0CNNY/9007199254740993"]);
  });

  it("draws its list the same on its own as inside the restore review", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    const alone = report((await evidence())!)!;
    const host = document.createElement("main");
    applyTokens(host);
    document.body.append(host);
    hosts.push(host);
    const review = FISCAL_SETUP.createRecovery!({
      locale: "en",
      selection: { ...selection },
      binding: { ...binding },
      prepare: fakeBox(),
    }) as unknown as LitElement;
    host.append(review);
    await review.updateComplete;
    const inside = (await deviceInvoices(review))!;
    const token = (name: string) => getComputedStyle(host).getPropertyValue(name).trim();
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-text-muted)";
    host.append(probe);
    const list = getComputedStyle(alone.querySelector("dl")!);
    expect(list.display).toBe("grid");
    expect(list.rowGap).toBe(token("--wt-space-2"));
    expect(list.marginBlockStart).toBe(token("--wt-space-3"));
    expect(list.marginBlockEnd).toBe(token("--wt-space-3"));
    expect(getComputedStyle(alone.querySelector("dd")!).marginInlineStart).toBe("0px");
    expect(getComputedStyle(alone.querySelector("dt")!).color).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(alone.querySelector("dd")!).overflowWrap).toBe("anywhere");
    const drawn = (section: Element) =>
      ["section", "h4", "p", "dl", "dt", "dd"].map((tag) => {
        const style = getComputedStyle(
          section.matches(tag) ? section : section.querySelector(tag)!,
        );
        return [
          tag,
          style.display,
          style.rowGap,
          style.marginBlockStart,
          style.marginBlockEnd,
          style.marginInlineStart,
          style.color,
          style.fontFamily,
          style.fontSize,
          style.fontWeight,
          style.overflowWrap,
        ];
      });
    expect(drawn(alone)).toEqual(drawn(inside));
  });

  it("speaks the page's language", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    const el = await evidence({ locale: "es", taxId: "B12345674", environment: "production" });
    expect(report(el!)!.textContent).toContain("Facturas vistas en este dispositivo");
    expect(report(el!)!.textContent).toContain("La lista puede estar incompleta.");
  });
});

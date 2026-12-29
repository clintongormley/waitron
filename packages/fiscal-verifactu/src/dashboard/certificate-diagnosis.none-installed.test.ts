import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { CertificateCardView } from "./client.js";
import type { AeatCertificateDiagnosis } from "./certificate-diagnosis.js";
import { evidence, permission, savedCard } from "../../test/diagnosis-browser-fixtures.js";
import type {
  CertificateDiagnosisRequest,
  CertificateDiagnosisResult,
} from "../certificate-diagnosis-contract.js";

const none: CertificateCardView = { ...savedCard, revision: null };
const REPLACEMENT_ONLY = "Choose the replacement file";

const hosts: HTMLElement[] = [];
let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  for (const host of hosts.splice(0)) {
    render(null, host);
    host.remove();
  }
  setLocale(locale);
});

const q = <T extends Element = HTMLElementTagNameMap["wt-button"]>(el: Element, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
const label = (el: Element, selector: string) => q(el, selector).textContent?.trim();
const chooser = (panel: Element) =>
  q<HTMLElementTagNameMap["wt-combobox"]>(panel, "[name=diagnosis-source]");
const picker = (el: Element) => q<HTMLElementTagNameMap["wt-file-input"]>(el, "wt-file-input");
const passphrase = (el: Element) => q<HTMLElementTagNameMap["wt-input"]>(el, "wt-input");

async function mountCard(
  over: Partial<CertificateDiagnosisResult> = {},
  auth = permission(),
  saved: CertificateCardView = none,
) {
  const request = vi.fn(async (path: string, method: string, body: unknown) => {
    if (method === "GET") return saved;
    if (path.endsWith("diagnose")) return evidence(body as CertificateDiagnosisRequest, over);
    return { outcome: "refused", reason: "unreachable" };
  });
  const handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
    request: request as DashboardRequest,
    permissionContinuation: auth.hook,
  });
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(handle.render(false), host);
  const card = host.querySelector("dashboard-aeat-certificate-card")!;
  await vi.waitFor(() => expect(q(card, "[data-test=certificate-action]")).not.toBeNull());
  return { card, request };
}

async function panelIn(el: Element): Promise<AeatCertificateDiagnosis> {
  await vi.waitFor(() => expect(q(el, "dashboard-aeat-certificate-diagnosis")).not.toBeNull());
  const panel = q<AeatCertificateDiagnosis>(el, "dashboard-aeat-certificate-diagnosis");
  await panel.updateComplete;
  return panel;
}

async function fill(el: HTMLElement & { updateComplete: Promise<unknown> }) {
  await picker(el).updateComplete;
  const data = new DataTransfer();
  data.items.add(new File([new Uint8Array([1, 2, 3])], "first.p12"));
  const native = q<HTMLInputElement>(picker(el), "input");
  native.files = data.files;
  native.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await el.updateComplete;
  await passphrase(el).updateComplete;
  await userEvent.fill(q(passphrase(el), "input"), "synthetic pass");
  await el.updateComplete;
}

function expectFileFieldsOnly(panel: AeatCertificateDiagnosis) {
  expect(picker(panel)).not.toBeNull();
  expect(passphrase(panel)).not.toBeNull();
  expect(chooser(panel)).toBeNull();
  expect(panel.shadowRoot!.textContent).not.toContain(REPLACEMENT_ONLY);
}

it("opens from a refused install on its file, and Edit selected file goes back to it", async () => {
  const { card } = await mountCard();
  await userEvent.click(q(card, "[data-test=certificate-action]"));
  await vi.waitFor(() => expect(q(card, "dashboard-aeat-certificate-dialog")).not.toBeNull());
  const editor = q<HTMLElementTagNameMap["dashboard-aeat-certificate-dialog"]>(
    card,
    "dashboard-aeat-certificate-dialog",
  );
  await editor.updateComplete;
  await fill(editor);
  await userEvent.click(q(editor, "[data-test=certificate-save]"));
  await vi.waitFor(() => expect(q(editor, "[data-test=editor-diagnose]")).not.toBeNull());
  await userEvent.click(q(editor, "[data-test=editor-diagnose]"));
  const panel = await panelIn(editor);
  expectFileFieldsOnly(panel);
  expect(picker(panel).files[0]!.name).toBe("first.p12");
  expect(label(panel, "[data-test=diagnosis-edit]")).toBe("Edit selected file");

  await userEvent.click(q(panel, "[data-test=diagnosis-edit]"));
  await vi.waitFor(() => expect(q(editor, "dashboard-aeat-certificate-diagnosis")).toBeNull());
  expect(editor.isConnected).toBe(true);
  expect(picker(editor).files[0]!.name).toBe("first.p12");
});

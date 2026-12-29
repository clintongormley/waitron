import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { html, render } from "lit";
import { applyTokens } from "@waitron/ui";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { CERTIFICATE_MAX_BYTES } from "../certificate-limits.js";
import { held } from "../../test/certificate-window-fixtures.js";
import { CertificateFields } from "./certificate-fields.js";
import { AeatCertificateClient } from "./client.js";

let host: HTMLElement;
let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
  host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  setLocale(locale);
});

function draw(fields: CertificateFields, pressed = false): void {
  const state = {
    timeZone: "Europe/Madrid",
    busy: false,
    pressed,
    changed: () => draw(fields, pressed),
  };
  render(html`${fields.render(state)}`, host);
}

const native = (tag: "wt-file-input" | "wt-input") =>
  host.querySelector(tag)!.shadowRoot!.querySelector("input")!;

async function fill(bytes: number, passphrase = "secret"): Promise<void> {
  await vi.waitFor(() => expect(native("wt-input")).not.toBeNull());
  await userEvent.upload(native("wt-file-input"), new File(["x".repeat(bytes)], "live.p12"));
  await userEvent.fill(native("wt-input"), passphrase);
}

it("gives the file and its passphrase once both are filled", async () => {
  const fields = new CertificateFields();
  draw(fields);
  expect(await fields.value()).toBeUndefined();
  await fill(3);
  expect(await fields.value()).toEqual({ pfxBase64: btoa("xxx"), passphrase: "secret" });
});

it("gives nothing for a file that is too large, and says so once pressed", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(CERTIFICATE_MAX_BYTES + 1);
  expect(await fields.value()).toBeUndefined();
  expect(host.querySelector("wt-file-input")!.error).toBe("");
  draw(fields, true);
  expect(host.querySelector("wt-file-input")!.error).toBe(
    "This file is too large to be a certificate.",
  );
});

it.each(["secret", ""])("starts empty and hidden once cleared, after '%s'", async (typed) => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3, typed);
  await userEvent.click(host.querySelector("wt-input")!.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(native("wt-input").type).toBe("text"));
  fields.clear();
  draw(fields);
  await vi.waitFor(() => expect(native("wt-input").type).toBe("password"));
  expect(native("wt-input").value).toBe("");
  expect(host.querySelector("wt-file-input")!.files).toEqual([]);
  expect(await fields.value()).toBeUndefined();
});

it("never sends the first file's passphrase with a replacement", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  await userEvent.upload(native("wt-file-input"), new File(["next"], "other.p12"));
  expect(await fields.value()).toBeUndefined();
  expect(native("wt-input").value).toBe("");
  await userEvent.fill(native("wt-input"), "new secret");
  expect(await fields.value()).toEqual({ pfxBase64: btoa("next"), passphrase: "new secret" });
});

const answer = {
  outcome: "read",
  holder: { kind: "company", legalName: "Deli", taxId: "B12345674" },
  validUntil: "2028-12-27T23:30:00Z",
  fingerprint: "abc",
  installed: false,
  nameDiffers: true,
};

it("shows the opened file's holder and venue expiry day until a replacement is picked", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const request = vi.fn<DashboardRequest>().mockResolvedValue(answer);
  const signal = new AbortController().signal;
  expect(await fields.read(new AeatCertificateClient(request as DashboardRequest), signal)).toEqual(
    answer,
  );
  expect(request.mock.calls).toEqual([
    [
      "/management-api/fiscal-certificate/read",
      "POST",
      { pfxBase64: btoa("xxx"), passphrase: "secret" },
      expect.objectContaining({ signal }),
    ],
  ]);
  draw(fields);
  await vi.waitFor(() => expect(native("wt-file-input").hidden).toBe(true));
  expect(host.textContent).toContain("Deli · B12345674");
  expect(host.textContent).toContain("28 Dec 2028");
  expect(host.querySelector('[slot="trigger"]')?.textContent).toContain("Choose another file");
  expect(native("wt-input").value).toBe("secret");
  await userEvent.upload(native("wt-file-input"), new File(["next"], "other.p12"));
  await vi.waitFor(() => expect(native("wt-file-input").hidden).toBe(false));
  expect(host.textContent).not.toContain("Deli");
  expect(native("wt-input").value).toBe("");
});

it("drops a read reply after the account clears the file", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const pending = held();
  const request = vi.fn<DashboardRequest>().mockReturnValue(pending.promise);
  const read = fields.read(
    new AeatCertificateClient(request as DashboardRequest),
    new AbortController().signal,
  );
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  fields.clear();
  pending.resolve(answer);
  expect(await read).toBeUndefined();
  draw(fields);
  expect(host.textContent).not.toContain("Deli");
});

const details = { legalName: "Deli", taxId: "B12345674" };

it("keeps Valid for a company name edit but never another tax ID or file", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce(answer)
    .mockResolvedValue({ reason: "valid" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.read(client, signal);
  expect(await fields.check(client, details, signal)).toEqual({ reason: "valid" });
  expect(request.mock.calls[1]?.[2]).toEqual({
    ...details,
    pfxBase64: btoa("xxx"),
    passphrase: "secret",
  });
  expect(fields.validFor({ ...details, legalName: "Deli SL" })).toBe(true);
  expect(fields.validFor({ ...details, taxId: "12345678Z" })).toBe(false);
  await userEvent.upload(native("wt-file-input"), new File(["next"], "other.p12"));
  expect(fields.validFor(details)).toBe(false);
  await fields.check(client, details, signal);
  expect(request).toHaveBeenCalledTimes(2);
});

it("checks a changed tax ID with the installed certificate and respects a name-bound answer", async () => {
  const fields = new CertificateFields();
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce({ reason: "valid", nameBound: true })
    .mockResolvedValueOnce({ reason: "not_accepted" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.check(client, details, signal);
  expect(request.mock.calls[0]?.[2]).toEqual(details);
  expect(fields.validFor(details)).toBe(true);
  expect(fields.validFor({ ...details, legalName: "Other" })).toBe(false);
  await fields.check(client, details, signal);
  expect(fields.validFor(details)).toBe(false);
});

it("Back drops even a successful check that answers afterwards", async () => {
  const fields = new CertificateFields();
  const pending = held();
  const request = vi.fn<DashboardRequest>().mockReturnValue(pending.promise);
  const controller = new AbortController();
  const check = fields.check(
    new AeatCertificateClient(request as DashboardRequest),
    details,
    controller.signal,
  );
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  controller.abort();
  pending.resolve({ reason: "valid" });
  expect(await check).toBeUndefined();
  expect(fields.validFor(details)).toBe(false);
});

it("does not resend an already installed file or keep a check across an account change", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const pending = held();
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce({ ...answer, installed: true })
    .mockReturnValueOnce(pending.promise);
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.read(client, signal);
  const check = fields.check(client, details, signal);
  await vi.waitFor(() => expect(request.mock.calls[1]?.[2]).toEqual(details));
  fields.clear();
  pending.resolve({ reason: "valid" });
  expect(await check).toBeUndefined();
  expect(fields.validFor(details)).toBe(false);
});

it("requires the file to open again after editing the passphrase even after Valid", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce(answer)
    .mockResolvedValueOnce({ reason: "valid" })
    .mockResolvedValueOnce({ outcome: "refused", reason: "passphrase_wrong" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.read(client, signal);
  await fields.check(client, details, signal);
  expect(fields.validFor(details)).toBe(true);
  await userEvent.fill(native("wt-input"), "mistyped");
  expect.soft(fields.validFor(details)).toBe(false);
  await fields.read(client, signal);
  expect(fields.validFor(details)).toBe(false);
});

it("prepares one save with the checked replacement and the original values and revision", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const expected = { ...details, legalName: "Original" };
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce(answer)
    .mockResolvedValueOnce({ reason: "valid" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.read(client, signal);
  expect(await fields.saveBody(details, expected, "rev", signal)).toBeUndefined();
  await fields.check(client, details, signal);
  expect(await fields.saveBody(details, expected, "rev", signal)).toEqual({
    ...details,
    expected,
    certificate: { pfxBase64: btoa("xxx"), passphrase: "secret", expectedRevision: "rev" },
  });
  const pending = fields.saveBody(details, expected, "rev", signal);
  fields.clear();
  expect(await pending).toBeUndefined();
});

it("omits an already installed file for a name edit and requires a check for a new ID", async () => {
  const fields = new CertificateFields();
  draw(fields);
  await fill(3);
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce({ ...answer, installed: true })
    .mockResolvedValueOnce({ reason: "valid" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const signal = new AbortController().signal;
  await fields.read(client, signal);
  const renamed = { ...details, legalName: "New" };
  expect(await fields.saveBody(renamed, details, "rev", signal)).toEqual({
    ...renamed,
    expected: details,
  });
  const changed = { ...details, taxId: "12345678Z" };
  expect(await fields.saveBody(changed, details, "rev", signal)).toBeUndefined();
  await fields.check(client, changed, signal);
  expect(await fields.saveBody(changed, details, "rev", signal)).toEqual({
    ...changed,
    expected: details,
  });
});

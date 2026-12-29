import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { html, render } from "lit";
import { applyTokens } from "@waitron/ui";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { CERTIFICATE_MAX_BYTES } from "../certificate-limits.js";
import { CertificateFields } from "./certificate-fields.js";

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
  const state = { busy: false, pressed, changed: () => draw(fields, pressed) };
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

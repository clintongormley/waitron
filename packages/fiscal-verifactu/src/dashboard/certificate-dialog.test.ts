import {
  held,
  permission,
  taxWindow,
  openedFile,
  savedCard,
} from "../../test/certificate-window-fixtures.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "lit";
import { EMPTY_REQUIRED, applyTokens } from "@waitron/ui";
import {
  currentLocale,
  registerCodeMessages,
  setLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { t } from "./strings.js";
import { VERIFACTU_DASHBOARD } from "./index.js";
import type { CertificateCardView, InstallAnswerView, InstallBody } from "./client.js";
import type { AeatCertificateCard } from "./certificate-card.js";
import type { AeatCertificateDialog } from "./certificate-dialog.js";

applyTokens(document.documentElement);

// The dashboard host registers this code's sentence; a module's suite stands in for it.
const CONNECTION_FAILED = "This browser could not connect to Waitron.";
registerCodeMessages({ "connection.failed": { en: CONNECTION_FAILED, es: CONNECTION_FAILED } });

function view(over: Partial<CertificateCardView> = {}): CertificateCardView {
  return {
    filing: true,
    revision: "rev-1",
    timeZone: "Europe/Madrid",
    installed: {
      kind: "representante",
      organisation: "BAR LUCÍA S.L.",
      taxId: "B12345678",
      taxIdMatches: true,
      issuer: "AC Representación (FNMT-RCM)",
      validFrom: "2025-10-03T08:00:00.000Z",
      validUntil: "2027-10-03T08:00:00.000Z",
      daysLeft: 350,
      stage: null,
      installedAt: "2025-11-14T09:12:00.000Z",
      source: "setup",
      installedByName: null,
      lastAcceptedAt: null,
    },
    ...over,
  };
}

type Reads = Array<() => Promise<CertificateCardView>>;
type Settle = { resolve(answer: InstallAnswerView): void; reject(reason: unknown): void };

const hosts: HTMLElement[] = [];
let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  for (const h of hosts.splice(0)) {
    render(null, h);
    h.remove();
  }
  setLocale(locale);
});

async function open(options: {
  details?: boolean;
  taxId?: string;
  reads?: Reads;
  install?: (body: InstallBody) => Promise<InstallAnswerView>;
}) {
  const reads = options.reads ?? [async () => view()];
  const install = vi.fn(
    options.install ?? (async () => ({ outcome: "installed", reason: "installed" }) as const),
  );
  let readCount = 0;
  const request = vi.fn<(...args: Parameters<DashboardRequest>) => Promise<unknown>>(
    (_path, method, body) => {
      if (method === "GET") {
        const read = reads[Math.min(readCount, reads.length - 1)]!;
        readCount += 1;
        return read();
      }
      return install(body as InstallBody);
    },
  );
  const window = await taxWindow();
  if (currentLocale() === "es") window.labels.continue = "Continuar";
  const saved = window.saved;
  if (options.taxId) saved.taxId = options.taxId;
  const persist = vi.fn(window.save);
  const handle = VERIFACTU_DASHBOARD.settingsPanels![0]!.create({
    taxWindow: async () => ({ ...window, save: persist }),
    request: request as unknown as DashboardRequest,
  });
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(handle.render(false), host);
  const card = host.querySelector("dashboard-aeat-certificate-card") as AeatCertificateCard;
  await vi.waitFor(() =>
    expect(card.shadowRoot?.querySelector("[data-test=certificate-action]")).not.toBeNull(),
  );
  if (options.details) handle.changeTaxDetails!();
  else await userEvent.click(card.shadowRoot!.querySelector("[data-test=certificate-action]")!);
  await vi.waitFor(() =>
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
  );
  const dialog = card.shadowRoot!.querySelector(
    "dashboard-aeat-certificate-dialog",
  ) as AeatCertificateDialog;
  await dialog.updateComplete;
  return { saved, persist, card, dialog, install, request, reads: () => readCount };
}

const q = <T extends Element = HTMLElement>(dialog: AeatCertificateDialog, selector: string) =>
  dialog.shadowRoot!.querySelector<T>(selector)!;
const fileField = (d: AeatCertificateDialog) =>
  q<HTMLElementTagNameMap["wt-file-input"]>(d, "wt-file-input");
const expiry = (d: AeatCertificateDialog) =>
  q<HTMLElementTagNameMap["wt-input"]>(d, "[name=validUntil]");
const idField = (d: AeatCertificateDialog) =>
  q<HTMLElementTagNameMap["wt-input"]>(d, "[name=taxId]");
const typeId = (d: AeatCertificateDialog, value: string) =>
  userEvent.fill(idField(d).shadowRoot!.querySelector("input")!, value);
const passField = (d: AeatCertificateDialog) => q<HTMLElementTagNameMap["wt-input"]>(d, "wt-input");
const actions = (d: AeatCertificateDialog) =>
  q<HTMLElementTagNameMap["wt-form-actions"]>(d, "wt-form-actions");
const save = (d: AeatCertificateDialog) =>
  q<HTMLElementTagNameMap["wt-button"]>(d, "[data-test=certificate-save]");

const BYTES = new Uint8Array([0x30, 0x82, 0x0d, 0xfb, 0x02, 0x01, 0x03, 0xff, 0x00, 0x7f]);
const BYTES_BASE64 = btoa(String.fromCharCode(...BYTES));

async function choose(dialog: AeatCertificateDialog, file: File) {
  const input = fileField(dialog).shadowRoot!.querySelector<HTMLInputElement>("input")!;
  const data = new DataTransfer();
  data.items.add(file);
  input.files = data.files;
  input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await dialog.updateComplete;
}

const certificate = () => new File([BYTES], "bar-lucia-2026.p12");

async function type(dialog: AeatCertificateDialog, value: string) {
  passField(dialog).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await dialog.updateComplete;
}

async function press(dialog: AeatCertificateDialog) {
  await userEvent.click(save(dialog));
  await dialog.updateComplete;
}

async function filled(dialog: AeatCertificateDialog) {
  await choose(dialog, certificate());
  await type(dialog, " cert pass 9 ");
}

const text = (el: Element | null | undefined) =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function closed(dialog: AeatCertificateDialog): Promise<Event> {
  return new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }));
}

async function validate(dialog: AeatCertificateDialog) {
  await press(dialog);
  await vi.waitFor(() => expect(text(save(dialog))).toBe(t("aeat_certificate.validate.title")));
  await press(dialog);
  await vi.waitFor(() => expect(text(save(dialog))).toBe(t("aeat_certificate.dialog.save")));
}

const FAILED = "Request unsuccessful, please try again.";

describe("dashboard-aeat-certificate-dialog", () => {
  const opened = openedFile;

  it("an installed file offers only Back until a name edit, then saves without checking or uploading", async () => {
    const { dialog, request, saved, persist } = await open({});
    request.mockResolvedValueOnce({ ...opened, installed: true, nameDiffers: false });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
    expect(actions(dialog).error).toBe("This certificate is already installed.");
    expect(save(dialog)).toBeNull();
    await type(dialog, "   ");
    await press(dialog);
    expect(persist).not.toHaveBeenCalled();
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    await type(dialog, " Bar Limited ");
    expect(actions(dialog).error).toBe("");
    expect(text(save(dialog))).toBe("Save");
    const done = closed(dialog);
    await press(dialog);
    await done;
    expect(persist).toHaveBeenCalledWith(
      { ...saved, legalName: "Bar Limited", expected: saved },
      expect.any(AbortSignal),
    );
    expect(request.mock.calls.filter(([, method]) => method === "POST")).toHaveLength(1);
  });

  it("confirms a replacement after a lost reply only if Read finds that file installed", async () => {
    const { dialog, request, persist } = await open({});
    request
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ reason: "valid" })
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ ...opened, installed: true });
    persist.mockImplementation(async (_body, _signal, installed) => {
      if (!(await installed?.())) throw { code: "connection.failed" };
    });
    await filled(dialog);
    await validate(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(actions(dialog).error).toBe("Request unsuccessful, please try again."),
    );
    expect(request.mock.calls[3]?.slice(0, 3)).toEqual([
      "/management-api/fiscal-certificate/read",
      "POST",
      { pfxBase64: BYTES_BASE64, passphrase: " cert pass 9 " },
    ]);
    const done = closed(dialog);
    await press(dialog);
    await done;
    expect(persist).toHaveBeenCalledTimes(2);
  });

  describe("Save after the box forgot the Valid answer", () => {
    const FORGOTTEN = { code: "fiscal.certificate_not_validated" };
    const checks = (request: Awaited<ReturnType<typeof open>>["request"]) =>
      request.mock.calls.filter(([path]) => path.endsWith("/check"));
    const word = (dialog: AeatCertificateDialog) => text(q(dialog, "[role=status] .word"));
    async function validated() {
      const window = await open({});
      const { dialog, request, persist } = window;
      request.mockResolvedValueOnce(opened).mockResolvedValueOnce({ reason: "valid" });
      persist.mockRejectedValueOnce(FORGOTTEN);
      await filled(dialog);
      await validate(dialog);
      return window;
    }
    function saveIsBusy(dialog: AeatCertificateDialog) {
      expect(text(save(dialog))).toBe("Save");
      expect(save(dialog).loading).toBe(true);
      expect(save(dialog).disabled).toBe(false);
      expect(save(dialog).variant).toBe("primary");
    }

    it("checks again and saves in the same press, with Save busy throughout", async () => {
      const { dialog, request, persist, saved } = await validated();
      const again = held<{ reason: string }>();
      const second = held<void>();
      request.mockReturnValueOnce(again.promise);
      persist.mockReturnValueOnce(second.promise);
      await vi.waitFor(() => expect(word(dialog)).toBe("Valid"));
      await press(dialog);
      await vi.waitFor(() => expect(word(dialog)).toBe("Checking with AEAT…"));
      saveIsBusy(dialog);
      expect(actions(dialog).error).toBe("");
      expect(persist).toHaveBeenCalledTimes(1);
      again.resolve({ reason: "valid" });
      await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(word(dialog)).toBe("Valid"));
      saveIsBusy(dialog);
      expect(checks(request)).toHaveLength(2);
      expect(checks(request)[1]?.[2]).toEqual(checks(request)[0]?.[2]);
      expect(persist.mock.calls[1]?.[0]).toEqual({
        ...saved,
        legalName: "Bar Ltd",
        expected: saved,
        certificate: {
          pfxBase64: BYTES_BASE64,
          passphrase: " cert pass 9 ",
          expectedRevision: "rev-1",
        },
      });
      const done = closed(dialog);
      second.resolve();
      await done;
    });

    it("moves from Details to Result and saves the name typed there", async () => {
      const { dialog, request, persist } = await validated();
      const again = held<{ reason: string }>();
      request.mockReturnValueOnce(again.promise);
      await userEvent.click(q(dialog, "[slot=cancel]"));
      await type(dialog, "Bar Limited");
      expect(text(save(dialog))).toBe("Save");
      await press(dialog);
      await vi.waitFor(() => expect(word(dialog)).toBe("Checking with AEAT…"));
      expect(text(q(dialog, "dl"))).toContain("Bar Limited");
      saveIsBusy(dialog);
      const done = closed(dialog);
      again.resolve({ reason: "valid" });
      await done;
      expect(checks(request)[1]?.[2]).toMatchObject({ legalName: "Bar Limited" });
      expect(persist.mock.calls.map(([body]) => body.legalName)).toEqual([
        "Bar Limited",
        "Bar Limited",
      ]);
    });

    it.each([
      ["closed", {}, "Could not be checked", "primary"],
      ["not_accepted", {}, "Not valid", "secondary"],
    ])("shows the answer %s and saves nothing", async (reason, more, shown, variant) => {
      const { dialog, request, persist } = await validated();
      request.mockResolvedValueOnce({ reason, ...more });
      await press(dialog);
      await vi.waitFor(() => expect(word(dialog)).toBe(shown));
      await vi.waitFor(() => expect(text(save(dialog))).toBe("Validate again"));
      expect(save(dialog).variant).toBe(variant);
      expect(save(dialog).loading).toBe(false);
      expect(persist).toHaveBeenCalledTimes(1);
    });

    it("an unknown tax ID goes to its field on Details and saves nothing", async () => {
      const { dialog, request, persist } = await validated();
      request.mockResolvedValueOnce({ reason: "tax_id_unknown", field: "taxId" });
      await press(dialog);
      await vi.waitFor(() => expect(q(dialog, "[name=taxId]")).not.toBeNull());
      const id = q<HTMLElementTagNameMap["wt-input"]>(dialog, "[name=taxId]");
      expect(id.error).toBe("AEAT does not recognise the tax ID B12345674.");
      expect(text(save(dialog))).toBe("Validate certificate");
      expect(persist).toHaveBeenCalledTimes(1);
    });

    it("a check that fails saves nothing", async () => {
      const { dialog, request, persist } = await validated();
      request.mockRejectedValueOnce({ code: "connection.failed" });
      await press(dialog);
      await vi.waitFor(() => expect(actions(dialog).error).toBe(FAILED));
      expect(text(save(dialog))).toBe("Validate again");
      expect(persist).toHaveBeenCalledTimes(1);
    });

    it("forgotten twice, says that the request was unsuccessful and stops at two Saves", async () => {
      const { dialog, request, persist } = await validated();
      request.mockResolvedValueOnce({ reason: "valid" });
      persist.mockRejectedValueOnce(FORGOTTEN);
      await press(dialog);
      await vi.waitFor(() => expect(actions(dialog).error).toBe(FAILED));
      expect(persist).toHaveBeenCalledTimes(2);
      expect(checks(request)).toHaveLength(2);
      expect(text(save(dialog))).toBe("Validate again");
      expect(text(q(dialog, "[role=status]"))).toBe("");
    });

    it("Back drops the check, and a late Valid saves nothing", async () => {
      const { dialog, request, persist } = await validated();
      const again = held<{ reason: string }>();
      request.mockReturnValueOnce(again.promise);
      await press(dialog);
      await vi.waitFor(() => expect(checks(request)).toHaveLength(2));
      await userEvent.click(q(dialog, "[slot=cancel]"));
      expect(checks(request)[1]?.[3]?.signal?.aborted).toBe(true);
      again.resolve({ reason: "valid" });
      await new Promise((done) => setTimeout(done));
      await dialog.updateComplete;
      expect(persist).toHaveBeenCalledTimes(1);
      expect(text(save(dialog))).toBe("Validate certificate");
      expect(save(dialog).loading).toBe(false);
    });

    it("rereads the card after Back during the second Save", async () => {
      const { dialog, request, persist } = await validated();
      request.mockResolvedValueOnce({ reason: "valid" });
      persist.mockReturnValueOnce(new Promise(() => {}));
      const announced = vi.fn();
      dialog.addEventListener("venue-identity-changed", announced);
      await press(dialog);
      await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
      expect(announced).not.toHaveBeenCalled();
      await userEvent.click(q(dialog, "[slot=cancel]"));
      expect(announced).toHaveBeenCalledOnce();
    });

    it("a cancelled sign-in leaves Result, Valid and Save as they were", async () => {
      const { dialog, request, persist } = await open({});
      const cancelled = { code: "management_session.proof_required" };
      dialog.taxWindow.wasSignInCancelled = (error) => error === cancelled;
      request.mockResolvedValueOnce(opened).mockResolvedValueOnce({ reason: "valid" });
      persist.mockRejectedValueOnce(cancelled);
      await filled(dialog);
      await validate(dialog);
      await press(dialog);
      await vi.waitFor(() => expect(save(dialog).loading).toBe(false));
      expect(persist).toHaveBeenCalledTimes(1);
      expect(word(dialog)).toBe("Valid");
      expect(text(save(dialog))).toBe("Save");
      expect(actions(dialog).error).toBe("");
      expect(checks(request)).toHaveLength(1);
    });

    it("a sign-in cancelled during the check saves nothing and offers no Save", async () => {
      const { dialog, request, persist } = await validated();
      const cancelled = { code: "management_session.proof_required" };
      dialog.taxWindow.wasSignInCancelled = (error) => error === cancelled;
      request.mockRejectedValueOnce(cancelled);
      await press(dialog);
      await vi.waitFor(() => expect(text(save(dialog))).toBe("Validate certificate"));
      expect(persist).toHaveBeenCalledTimes(1);
    });

    it("a changed name alone never checks", async () => {
      const { dialog, request, persist } = await open({ details: true });
      persist.mockRejectedValueOnce(FORGOTTEN);
      await type(dialog, "Bar Limited");
      await press(dialog);
      await vi.waitFor(() => expect(actions(dialog).error).toBe(FAILED));
      expect(persist).toHaveBeenCalledTimes(1);
      expect(checks(request)).toHaveLength(0);
      expect(passField(dialog).value).toBe("Bar Limited");
    });
  });

  it("an unknown tax ID returns to Details, where it is marked until it is corrected", async () => {
    const { dialog, request } = await open({});
    request
      .mockResolvedValueOnce({
        ...opened,
        holder: { kind: "person", legalName: null, taxId: null },
      })
      .mockResolvedValueOnce({ reason: "tax_id_unknown", field: "taxId" })
      .mockResolvedValueOnce({ reason: "valid" });
    await filled(dialog);
    await press(dialog);
    const id = () => idField(dialog);
    await vi.waitFor(() => expect(id()).not.toBeNull());
    expect(id().disabled).toBe(false);
    await press(dialog);
    await vi.waitFor(() =>
      expect(id()?.error).toBe("AEAT does not recognise the tax ID B12345674."),
    );
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(id()));
    expect(id().invalid).toBe(true);
    await type(dialog, "Bar Limited");
    expect(passField(dialog).invalid).toBe(false);
    expect(id().invalid).toBe(true);
    await typeId(dialog, "B87654323");
    expect([id().invalid, id().error]).toEqual([false, ""]);
    expect(text(save(dialog))).toBe("Validate certificate");
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "[role=status] .word"))).toBe("Valid"));
    expect(request.mock.calls.at(-1)![2]).toMatchObject({
      legalName: "Bar Limited",
      taxId: "B87654323",
    });
  });

  it("Back cancels a check and a late Valid cannot enable Save", async () => {
    const { dialog, request } = await open({});
    let resolve!: (value: { reason: string }) => void;
    const late = new Promise<{ reason: string }>((done) => (resolve = done));
    request
      .mockResolvedValueOnce(opened)
      .mockReturnValueOnce(late)
      .mockResolvedValueOnce({ reason: "closed" });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(text(save(dialog))).toBe("Validate certificate"));
    const statusRegion = q(dialog, "[role=status]");
    await press(dialog);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    expect(q(dialog, "[role=status]")).toBe(statusRegion);
    expect(text(q(dialog, "[role=status] .word"))).toBe("Checking with AEAT…");
    expect(save(dialog).disabled).toBe(true);
    await userEvent.click(q(dialog, "[slot=cancel]"));
    expect(request.mock.calls[2]?.[3]?.signal?.aborted).toBe(true);
    resolve({ reason: "valid" });
    await late;
    await dialog.updateComplete;
    expect(text(save(dialog))).toBe("Validate certificate");
    await press(dialog);
    await vi.waitFor(() => expect(text(save(dialog))).toBe("Validate again"));
    expect(text(q(dialog, "[role=status]"))).toContain("Could not be checked");
  });

  it.each(["company", "person"] as const)(
    "keeps what was typed beside another %s's certificate when the file changes",
    async (kind) => {
      const { dialog, request } = await open({});
      const holder = { ...opened.holder, kind, legalName: "Other", taxId: "B87654323" };
      request
        .mockResolvedValueOnce({ ...opened, holder })
        .mockResolvedValueOnce(opened)
        .mockResolvedValueOnce({ ...opened, holder });
      const readAnother = async () => {
        await filled(dialog);
        await press(dialog);
        await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
        expect(text(save(dialog))).toBe("Validate certificate");
      };
      await readAnother();
      expect(text(q(dialog, ".form"))).toContain("Other · B87654323");
      expect(passField(dialog).value).toBe("Bar");
      expect(idField(dialog).value).toBe("B12345674");
      await userEvent.click(q(dialog, "[slot=cancel]"));
      await readAnother();
      expect(passField(dialog).value).toBe("Bar Ltd");
      expect(text(q(dialog, ".form"))).not.toContain("Issued to");
      await type(dialog, "My bar");
      await typeId(dialog, "B87654323");
      await userEvent.click(q(dialog, "[slot=cancel]"));
      await readAnother();
      expect(passField(dialog).value).toBe("My bar");
      expect(idField(dialog).value).toBe("B87654323");
      expect(text(q(dialog, ".form"))).toContain("Other · B87654323");
    },
  );

  it("saves only the name and tax ID that were validated, with the change named beside the answer", async () => {
    const { dialog, request, saved, persist } = await open({});
    request
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ reason: "other_taxpayer" })
      .mockResolvedValueOnce({ reason: "valid", nameBound: true })
      .mockResolvedValueOnce({ reason: "valid" });
    const back = () => userEvent.click(q(dialog, "[slot=cancel]"));
    const answered = (word: string) =>
      vi.waitFor(() => expect(text(q(dialog, "[role=status]"))).toContain(word));
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(idField(dialog)).not.toBeNull());
    await typeId(dialog, "B87654323");
    await press(dialog);
    await answered("This certificate is for another tax ID.");
    expect(text(q(dialog, ".form"))).toContain("The tax ID changes from B12345674 to B87654323.");
    expect(text(save(dialog))).toBe("Validate again");
    await press(dialog);
    await answered("Valid");
    expect(text(save(dialog))).toBe("Save");
    await back();
    expect(text(save(dialog))).toBe("Save");
    await type(dialog, "Bar Limited");
    expect(text(save(dialog))).toBe("Validate certificate");
    await type(dialog, "Bar Ltd");
    expect(text(save(dialog))).toBe("Save");
    await typeId(dialog, "B98765432");
    expect(text(save(dialog))).toBe("Validate certificate");
    await press(dialog);
    await vi.waitFor(() => expect(text(save(dialog))).toBe("Save"));
    expect(persist).not.toHaveBeenCalled();
    const done = closed(dialog);
    await press(dialog);
    await done;
    expect(persist).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ taxId: "B98765432", expected: saved }),
      expect.any(AbortSignal),
      expect.any(Function),
    );
  });

  it("an installed file's sentence goes at the first key and stays away, and the button stays, grey while the saved tax ID is typed", async () => {
    const { dialog, request } = await open({});
    request.mockResolvedValueOnce({ ...opened, installed: true, nameDiffers: false });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(idField(dialog)).not.toBeNull());
    expect(actions(dialog).error).toBe("This certificate is already installed.");
    for (const typed of ["B1234567", "B12345674", "b-12345674", "B87654323"]) {
      await typeId(dialog, typed);
      await dialog.updateComplete;
      expect(actions(dialog).error).toBe("");
      expect(save(dialog).disabled).toBe(!["B1234567", "B87654323"].includes(typed));
    }
    expect(text(save(dialog))).toBe("Validate certificate");
  });

  it("on a live box an installed file's sentence comes back once the name is typed back", async () => {
    const { dialog, request, saved } = await open({});
    dialog.taxWindow.mode = "live";
    request.mockResolvedValueOnce({ ...opened, installed: true, nameDiffers: false });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
    await type(dialog, "Bar Limited");
    expect([actions(dialog).error, text(save(dialog))]).toEqual(["", "Save"]);
    await type(dialog, saved.legalName);
    expect(actions(dialog).error).toBe("This certificate is already installed.");
    expect(save(dialog)).toBeNull();
  });

  it("returns to the installed details from a read replacement and forgets the file", async () => {
    const { dialog, request } = await open({ details: true });
    request.mockResolvedValueOnce(openedFile);
    await userEvent.click(q(dialog, "[data-test=choose-certificate]"));
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
    await userEvent.click(q(dialog, "[slot=cancel]"));
    expect(text(q(dialog, "[slot=cancel]"))).toBe("Back");
    await userEvent.click(q(dialog, "[slot=cancel]"));
    expect(expiry(dialog).value).toBe("3 Oct 2027");
    await userEvent.click(q(dialog, "[data-test=choose-certificate]"));
    expect(fileField(dialog).files).toHaveLength(0);
    expect(passField(dialog).value).toBe("");
  });

  it("shows another live company's details with only Back", async () => {
    const { dialog, request } = await open({});
    dialog.taxWindow.mode = "live";
    request.mockResolvedValueOnce({
      outcome: "refused",
      reason: "other_taxpayer",
      field: "file",
      holder: { ...opened.holder, taxId: "B87654323" },
      validUntil: opened.validUntil,
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "dl"))).toContain("B87654323"));
    expect(actions(dialog).error).toBe("This certificate is for another tax ID.");
    expect(save(dialog)).toBeNull();
    expect(passField(dialog)).toBeNull();
    await userEvent.click(q(dialog, "[slot=cancel]"));
    expect(fileField(dialog).files).toHaveLength(1);
  });

  it("offers Save for a name-bound answer after trimming spaces", async () => {
    const { dialog, request } = await open({});
    request
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ reason: "valid", nameBound: true });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
    await type(dialog, "Ana ");
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "[role=status]"))).toContain("Valid"));
    expect(text(save(dialog))).toBe("Save");
  });

  it("rereads the card after Back during Save", async () => {
    const { dialog, request, persist } = await open({});
    request.mockResolvedValueOnce(opened).mockResolvedValueOnce({ reason: "valid" });
    request.mockRejectedValueOnce({ code: "connection.failed" });
    persist.mockImplementationOnce(() => new Promise(() => {}));
    await filled(dialog);
    await validate(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce());
    await userEvent.click(q(dialog, "[slot=cancel]"));
    await vi.waitFor(() =>
      expect(request.mock.calls.filter(([, method]) => method === "GET")).toHaveLength(2),
    );
    await dialog.updateComplete;
    expect(dialog.savedCard?.timeZone).toBe("Europe/Madrid");
    expect(passField(dialog).value).toBe("Bar Ltd");
  });

  it("Continue only reads, Back keeps edits and Valid waits for an explicit Save", async () => {
    const { dialog, request, saved, persist } = await open({});
    request
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ reason: "valid" });
    dialog.taxWindow.mode = "live";
    expect(fileField(dialog).copy.drop).toBe("Drag the certificate file here, or");
    expect(fileField(dialog).copy.choose).toBe("Choose file");
    await filled(dialog);
    expect(text(save(dialog))).toBe("Continue");
    await press(dialog);
    const file = { pfxBase64: BYTES_BASE64, passphrase: " cert pass 9 " };
    await vi.waitFor(() =>
      expect(request.mock.calls[1]?.slice(0, 3)).toEqual([
        "/management-api/fiscal-certificate/read",
        "POST",
        file,
      ]),
    );
    expect(request).toHaveBeenCalledTimes(2);
    expect(q(dialog, "dl")).toBeNull();
    expect(expiry(dialog).value).toBe("30 Jun 2027");
    expect(expiry(dialog).disabled).toBe(true);
    expect(expiry(dialog).previousElementSibling).toBe(q(dialog, "[name=taxId]"));
    expect(fileField(dialog)).toBeNull();
    expect(passField(dialog).value).toBe("Bar Ltd");
    expect(dialog.shadowRoot!.activeElement).toBe(passField(dialog));
    await type(dialog, "Bar Limited");
    await userEvent.click(q(dialog, "[slot=cancel]"));
    expect(passField(dialog).value).toBe(file.passphrase);
    expect(fileField(dialog).files[0]?.name).toBe(certificate().name);
    await press(dialog);
    await vi.waitFor(() => expect(passField(dialog).value).toBe("Bar Limited"));
    expect(text(save(dialog))).toBe("Validate certificate");
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "[role=status]"))).toContain("Valid"));
    const details = { ...saved, legalName: "Bar Limited" };
    expect(request.mock.calls[3]?.slice(0, 3)).toEqual([
      "/management-api/fiscal-certificate/check",
      "POST",
      { ...details, ...file },
    ]);
    expect(persist).not.toHaveBeenCalled();
    expect(text(save(dialog))).toBe("Save");
    const done = closed(dialog);
    await press(dialog);
    await done;
    expect(persist).toHaveBeenCalledWith(
      { ...details, expected: saved, certificate: { ...file, expectedRevision: "rev-1" } },
      expect.any(AbortSignal),
      expect.any(Function),
    );
  });

  it("opens from the card with the two required fields and a help step that keeps both entries", async () => {
    const { dialog } = await open({});
    const wtDialog = q(dialog, "wt-modal");
    expect(wtDialog.getAttribute("heading")).toBe("Change tax details");
    expect(q(dialog, "[data-test=certificate-intro]")).toBeNull();
    const file = fileField(dialog);
    expect(file.getAttribute("name")).toBe("certificate-file");
    expect(file.accept).toBe(".pfx,.p12");
    expect(file.label).toBe("Certificate file (.pfx or .p12)");
    expect(file.required).toBe(true);
    const pass = passField(dialog);
    expect(pass.getAttribute("name")).toBe("certificate-passphrase");
    expect(pass.type).toBe("password");
    expect(pass.required).toBe(true);
    const link = q(dialog, ".guide-link");
    expect(getComputedStyle(link).fontWeight).toBe("400");
    expect(text(link)).toBe("Where to find your certificate");
    expect(pass.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await filled(dialog);
    const linkColor = getComputedStyle(link).color;
    await userEvent.click(link);
    expect(wtDialog.getAttribute("heading")).toBe("Where to find your certificate");
    expect(dialog.shadowRoot!.querySelectorAll("[data-test=export-guide]")).toHaveLength(3);
    expect(getComputedStyle(q(dialog, ".export-guides a")).color).toBe(linkColor);
    expect(fileField(dialog)).toBeNull();
    expect(save(dialog)).toBeNull();
    const back = q(dialog, "wt-button");
    expect(text(back)).toBe("Back");
    await userEvent.click(back);
    expect(fileField(dialog).files[0]?.name).toBe("bar-lucia-2026.p12");
    expect(passField(dialog).value).toBe(" cert pass 9 ");
  });

  it("Back from the help puts the focus on the file, not on an empty password that is marked", async () => {
    const { dialog } = await open({});
    await press(dialog);
    expect([fileField(dialog).error, passField(dialog).error]).toEqual([
      EMPTY_REQUIRED,
      EMPTY_REQUIRED,
    ]);
    await userEvent.click(q(dialog, ".guide-link"));
    await userEvent.click(q(dialog, "[slot=cancel]"));
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.activeElement?.localName).toMatch(/^wt-.*input$/),
    );
    expect(dialog.shadowRoot!.activeElement).toBe(fileField(dialog));
  });

  it.each([
    ["live", {}],
    ["Preparation", { practice: true as const }],
  ])("uses the same tax details title for a first certificate (%s)", async (_, box) => {
    const { dialog } = await open({
      reads: [async () => view({ revision: null, installed: null, ...box })],
    });
    expect(q(dialog, "wt-modal").getAttribute("heading")).toBe("Change tax details");
    expect(q(dialog, "[data-test=certificate-intro]")).toBeNull();
  });

  it("uses the tax details title alone for a replacement in Preparation", async () => {
    const { dialog } = await open({ reads: [async () => view({ practice: true })] });
    expect(q(dialog, "wt-modal").getAttribute("heading")).toBe("Change tax details");
    expect(q(dialog, "[data-test=certificate-intro]")).toBeNull();
  });

  describe.each([
    [1280, 448],
    [390, 382],
  ])("in a %i px wide browser", (width, expected) => {
    const original = [innerWidth, innerHeight] as const;
    beforeEach(() => page.viewport(width, 900));
    afterEach(() => page.viewport(...original));

    it.each(["en", "es"])(
      "keeps one width through a chosen file and refusals: %s",
      async (language) => {
        setLocale(language);
        const answers: InstallAnswerView[] = [
          { outcome: "refused", reason: "passphrase_wrong", field: "passphrase" },
          { outcome: "refused", reason: "check_failed" },
        ];
        const { dialog } = await open({
          reads: [async () => view({ revision: null, installed: null, practice: true })],
          install: async () => answers.shift()!,
        });
        const root = q(dialog, "wt-modal").shadowRoot!;
        const shape = () => {
          const body = root.querySelector<HTMLElement>(".body")!;
          return {
            width: root.querySelector("dialog")!.offsetWidth,
            sideways: body.scrollWidth > body.clientWidth,
          };
        };
        const steady = { width: expected, sideways: false };
        const seen = { empty: shape() } as Record<string, ReturnType<typeof shape>>;

        await choose(dialog, new File([BYTES], "a.p12"));
        await fileField(dialog).updateComplete;
        seen.chosen = shape();

        await type(dialog, "x");
        await press(dialog);
        await vi.waitFor(() => expect(passField(dialog).error).not.toBe(""));
        await passField(dialog).updateComplete;
        seen.refusedField = shape();

        await type(dialog, "y");
        await press(dialog);
        await vi.waitFor(() => expect(actions(dialog).error).not.toBe(""));
        await actions(dialog).updateComplete;
        seen.refusedBottom = shape();

        expect(seen).toEqual({
          empty: steady,
          chosen: steady,
          refusedField: steady,
          refusedBottom: steady,
        });
      },
    );
  });

  it("opens with focus on its body, and Tab moves to the file", async () => {
    const { dialog } = await open({});
    const shown = q(dialog, "wt-modal").shadowRoot!;
    expect(dialog.shadowRoot!.activeElement?.localName).toBe("wt-modal");
    expect(shown.activeElement).toBe(shown.querySelector(".body"));
    await userEvent.keyboard("{Tab}");
    expect(dialog.shadowRoot!.activeElement).toBe(fileField(dialog));
  });

  it("asks for no certificate type: the server reads it from the file", async () => {
    const { dialog } = await open({});
    expect(dialog.shadowRoot!.querySelector("wt-combobox")).toBeNull();
    expect(dialog.shadowRoot!.querySelector('[name="certificate-kind"]')).toBeNull();
  });

  it("marks the missing file on Save after typing only a password", async () => {
    const { dialog, install, request } = await open({});
    expect(save(dialog).disabled).toBe(false);
    expect(save(dialog).variant).toBe("primary");
    expect(text(save(dialog))).toBe("Continue");
    await type(dialog, "secret");
    expect(save(dialog).disabled).toBe(false);
    expect(save(dialog).variant).toBe("primary");
    request.mockClear();
    await press(dialog);
    const file = fileField(dialog);
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(file));
    expect(file.error).toBe(EMPTY_REQUIRED);
    expect(file.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
    expect(file.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(save(dialog).disabled).toBe(true);
    expect(request).not.toHaveBeenCalled();
    await choose(dialog, certificate());
    expect(file.error).toBe("");
    expect(save(dialog).disabled).toBe(false);
    expect(save(dialog).variant).toBe("primary");
    expect(install).not.toHaveBeenCalled();
  });

  it("marks an empty password on Save, sends nothing, and re-checks on every change", async () => {
    const { dialog, install } = await open({});
    await choose(dialog, certificate());
    await press(dialog);
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    expect(passField(dialog).shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(actions(dialog).error).toBe("");
    expect(save(dialog).disabled).toBe(true);
    expect(install).not.toHaveBeenCalled();
    await type(dialog, "x");
    expect(passField(dialog).error).toBe("");
    expect(actions(dialog).error).toBe("");
    expect(save(dialog).disabled).toBe(false);
    await type(dialog, "");
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    expect(passField(dialog).shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(actions(dialog).error).toBe("");
  });

  it.each([
    ["the file, when it is too large", new Uint8Array(100 * 1024 + 1), "", "file"],
    ["the passphrase, when it is empty", BYTES, "", "passphrase"],
  ] as const)("moves focus to %s, after an invalid Save", async (_name, bytes, pass, field) => {
    const { dialog } = await open({});
    await choose(dialog, new File([bytes], "bar-lucia-2026.p12"));
    await type(dialog, pass);
    await press(dialog);
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.activeElement).toBe(
        field === "file" ? fileField(dialog) : passField(dialog),
      ),
    );
  });

  it("marks a file over 100 KiB under the file without a request, and sends one of exactly 100 KiB", async () => {
    const { dialog, install } = await open({
      install: async () => ({ outcome: "refused", reason: "unreadable", field: "file" }),
    });
    await choose(dialog, new File([new Uint8Array(100 * 1024 + 1)], "big.p12"));
    await type(dialog, "secret");
    await press(dialog);
    expect(fileField(dialog).error).toBe("This file is too large to be a certificate.");
    expect(actions(dialog).error).toBe("");
    expect(install).not.toHaveBeenCalled();
    await choose(dialog, new File([new Uint8Array(100 * 1024)], "limit.p12"));
    expect(passField(dialog).value).toBe("");
    await type(dialog, "secret");
    expect(fileField(dialog).error).toBe("");
    await press(dialog);
    await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(1));
  });

  it("sends a null revision only on Save for a first installation", async () => {
    const { dialog, request, persist } = await open({
      reads: [async () => view({ revision: null, installed: null })],
    });
    request.mockResolvedValueOnce(openedFile).mockResolvedValueOnce({ reason: "valid" });
    await filled(dialog);
    await validate(dialog);
    expect(persist).not.toHaveBeenCalled();
    await press(dialog);
    await vi.waitFor(() =>
      expect(persist.mock.calls[0]?.[0].certificate).toEqual({
        pfxBase64: BYTES_BASE64,
        passphrase: " cert pass 9 ",
        expectedRevision: null,
      }),
    );
  });

  type Case = [string, InstallAnswerView, "file" | "passphrase" | "bottom", string];
  const cases: Case[] = [
    [
      "local check unavailable",
      { outcome: "refused", reason: "unavailable" },
      "bottom",
      "Request unsuccessful, please try again.",
    ],
    [
      "E2 wrong password",
      { outcome: "refused", reason: "passphrase_wrong", field: "passphrase" },
      "passphrase",
      "This password does not open the file.",
    ],
    [
      "E3 another taxpayer",
      {
        outcome: "refused",
        reason: "other_taxpayer",
        field: "file",
        details: { nif: "B87654321", taxpayerNif: "B12345678" },
      },
      "file",
      "This certificate is for tax ID B87654321, not B12345678.",
    ],
    [
      "E4 expired",
      { outcome: "refused", reason: "expired", field: "file", details: { date: "2026-10-01" } },
      "file",
      "This certificate expired on 1 Oct 2026.",
    ],
    [
      "not yet valid",
      {
        outcome: "refused",
        reason: "not_yet_valid",
        field: "file",
        details: { date: "2026-11-03" },
      },
      "file",
      "This certificate is valid only from 3 Nov 2026.",
    ],
    [
      "E6 old encryption",
      { outcome: "refused", reason: "old_encryption", field: "file" },
      "file",
      "This file uses an old encryption.",
    ],
    [
      "unreadable",
      { outcome: "refused", reason: "unreadable", field: "file" },
      "file",
      "Waitron cannot read this certificate file.",
    ],
    [
      "no private key",
      { outcome: "refused", reason: "no_private_key", field: "file" },
      "file",
      "This file has no private key.",
    ],
    [
      "too large",
      { outcome: "refused", reason: "too_large", field: "file" },
      "file",
      "This file is too large to be a certificate.",
    ],
    [
      "anything else",
      { outcome: "refused", reason: "check_failed" },
      "bottom",
      "Request unsuccessful, please try again.",
    ],
    [
      "a reason this copy does not know",
      { outcome: "refused", reason: "something_new" },
      "bottom",
      "Request unsuccessful, please try again.",
    ],
  ];

  it.each(cases)(
    "%s: puts its sentence where it belongs and leaves Save enabled",
    async (_name, answer, place, sentence) => {
      const { dialog } = await open({ install: async () => answer });
      await filled(dialog);
      await press(dialog);
      await vi.waitFor(() =>
        expect(
          place === "file"
            ? fileField(dialog).error
            : place === "passphrase"
              ? passField(dialog).error
              : actions(dialog).error,
        ).toBe(sentence),
      );
      if (place !== "file") expect(fileField(dialog).error).toBe("");
      if (place !== "passphrase") expect(passField(dialog).error).toBe("");
      if (place !== "bottom") expect(actions(dialog).error).toBe("");
      expect(save(dialog).disabled).toBe(false);
      expect(save(dialog).variant).toBe("primary");
    },
  );

  it("puts the focus on a refused password, with its text selected", async () => {
    const { dialog } = await open({
      install: async () => ({
        outcome: "refused",
        reason: "passphrase_wrong",
        field: "passphrase",
      }),
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(passField(dialog).error).toBe("This password does not open the file."),
    );
    await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(passField(dialog)));
    const typed = passField(dialog).shadowRoot!.querySelector("input")!;
    await vi.waitFor(() =>
      expect([typed.selectionStart, typed.selectionEnd]).toEqual([0, " cert pass 9 ".length]),
    );
  });

  it("keeps a field's refusal until that field changes, and a bottom one until Save is pressed again", async () => {
    const answers: InstallAnswerView[] = [
      { outcome: "refused", reason: "passphrase_wrong", field: "passphrase" },
      { outcome: "refused", reason: "unavailable" },
      { outcome: "refused", reason: "unreadable", field: "file" },
    ];
    const { dialog } = await open({ install: async () => answers.shift()! });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(passField(dialog).error).toBe("This password does not open the file."),
    );
    await choose(dialog, new File([BYTES], "other.p12"));
    expect(passField(dialog).value).toBe("");
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    await type(dialog, "cert pass 9");
    expect(passField(dialog).error).toBe("");
    expect(actions(dialog).error).toBe("");
    await press(dialog);
    await vi.waitFor(() => expect(actions(dialog).error).toBe(FAILED));
    await type(dialog, "cert pass 10");
    expect(actions(dialog).error).toBe(FAILED);
    await press(dialog);
    await vi.waitFor(() =>
      expect(fileField(dialog).error).toBe("Waitron cannot read this certificate file."),
    );
    expect(actions(dialog).error).toBe("");
    await choose(dialog, certificate());
    expect(fileField(dialog).error).toBe("");
    expect(actions(dialog).error).toBe("");
  });

  const errors: Array<[string, "file" | "bottom", string]> = [
    ["fiscal.certificate_changed", "bottom", "The installed certificate changed."],
    ["fiscal.certificate_too_large", "file", "This file is too large to be a certificate."],
    [
      "fiscal.certificate_not_used",
      "bottom",
      "This box does not send records to AEAT, so it needs no certificate.",
    ],
    ["fiscal.certificate_request_invalid", "bottom", "Waitron could not read this request."],
    ["connection.failed", "bottom", "Request unsuccessful, please try again."],
  ];

  it.each(errors)(
    "a request refused with %s says so and leaves Save enabled",
    async (code, place, sentence) => {
      const { dialog } = await open({
        install: async () => Promise.reject({ code, params: {} }),
      });
      await filled(dialog);
      await press(dialog);
      if (place === "file") {
        await vi.waitFor(() => expect(fileField(dialog).error).toBe(sentence));
        expect(actions(dialog).error).toBe("");
      } else {
        await vi.waitFor(() => expect(actions(dialog).error).toBe(sentence));
        expect(fileField(dialog).error).toBe("");
      }
      expect(save(dialog).disabled).toBe(false);
    },
  );

  it("after someone else installed meanwhile, closing shows their certificate and the next Save sends its revision", async () => {
    const replaced = view({ revision: "rev-2" });
    replaced.installed = { ...replaced.installed!, organisation: "OTRO BAR S.L." };
    let attempts = 0;
    const { card, dialog, install, reads } = await open({
      reads: [async () => view(), async () => replaced],
      install: async () => {
        attempts += 1;
        if (attempts === 1) return Promise.reject({ code: "fiscal.certificate_changed" });
        return { outcome: "refused", reason: "unreadable", field: "file" };
      },
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(actions(dialog).error).toBe("The installed certificate changed."),
    );
    expect(reads()).toBe(1);

    const close = closed(dialog);
    await userEvent.click(q(dialog, "[data-test=certificate-cancel]"));
    await close;
    await vi.waitFor(() => expect(reads()).toBe(2));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    expect(text(card.shadowRoot!.querySelector("dd[data-test=issued-to]"))).toBe("OTRO BAR S.L.");

    await userEvent.click(card.shadowRoot!.querySelector("[data-test=certificate-action]")!);
    await vi.waitFor(() =>
      expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
    );
    const again = card.shadowRoot!.querySelector(
      "dashboard-aeat-certificate-dialog",
    ) as AeatCertificateDialog;
    await again.updateComplete;
    expect(again.revision).toBe("rev-2");
    expect(install).toHaveBeenCalledOnce();
  });

  it("closing after a refusal that is not a conflict reads nothing again", async () => {
    const { dialog, reads } = await open({
      install: async () => ({ outcome: "refused", reason: "unreadable", field: "file" }),
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(fileField(dialog).error).toBe("Waitron cannot read this certificate file."),
    );
    const close = closed(dialog);
    await userEvent.click(q(dialog, "[data-test=certificate-cancel]"));
    await close;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reads()).toBe(1);
  });

  it.each([
    ["connection.failed", { code: "connection.failed" }],
    ["server.internal", { code: "server.internal", status: 500 }],
  ])("closing after a lost reply reads the card again (%s)", async (_code, rejection) => {
    const { card, dialog, reads } = await open({
      reads: [async () => view(), async () => view({ revision: "rev-2" })],
      install: async () => Promise.reject(rejection),
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(actions(dialog).error).not.toBe(""));
    expect(reads()).toBe(1);
    const close = closed(dialog);
    await userEvent.click(q(dialog, "[data-test=certificate-cancel]"));
    await close;
    await vi.waitFor(() => expect(reads()).toBe(2));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
  });

  it("says the request errors in Spanish", async () => {
    setLocale("es");
    const { dialog } = await open({
      install: async () => Promise.reject({ code: "fiscal.certificate_not_used" }),
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() =>
      expect(actions(dialog).error).toBe(
        "Este servidor no envía registros a la AEAT, así que no necesita certificado.",
      ),
    );
    expect(text(save(dialog))).toBe("Continuar");
  });

  it.each([
    ["en", "unreachable", "Waitron could not reach AEAT's test service."],
    ["en", "closed", "AEAT did not answer."],
    ["en", "not_accepted", "AEAT did not accept this certificate."],
    ["en", "aeat_refused", "This certificate cannot submit records for your tax ID."],
    ["en", "aeat_fault", "AEAT answered with an error."],
    ["en", "aeat_http", "AEAT answered with an error."],
    ["es", "not_accepted", "La AEAT no ha aceptado este certificado."],
    ["es", "aeat_refused", "Este certificado no permite enviar registros para tu NIF."],
  ])("shows %s %s at Check and offers another attempt", async (language, reason, sentence) => {
    setLocale(language);
    const { dialog, request, persist } = await open({});
    request
      .mockResolvedValueOnce(openedFile)
      .mockResolvedValueOnce({ reason })
      .mockResolvedValueOnce({ reason: "valid" });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "[role=status]"))).toContain(sentence));
    expect(text(save(dialog))).toBe(t("aeat_certificate.validate.again"));
    expect(save(dialog).disabled).toBe(false);
    expect(save(dialog).variant).toBe(
      ["not_accepted", "aeat_refused"].includes(reason) ? "secondary" : "primary",
    );
    await press(dialog);
    await vi.waitFor(() =>
      expect(text(q(dialog, "[role=status] .word"))).toBe(t("aeat_certificate.validate.valid")),
    );
    expect(text(save(dialog))).toBe(t("aeat_certificate.dialog.save"));
    expect(save(dialog).disabled).toBe(false);
    expect(persist).not.toHaveBeenCalled();
  });

  it("on installed closes, and the card shows the installed line and reads again", async () => {
    const renewed = view({
      revision: "rev-2",
      installed: { ...view().installed!, checkedAt: "2026-10-18T11:05:00.000Z" },
    });
    const { card, dialog, reads, request } = await open({
      reads: [async () => view(), async () => renewed],
    });
    request.mockResolvedValueOnce(openedFile).mockResolvedValueOnce({ reason: "valid" });
    await filled(dialog);
    const close = closed(dialog);
    await validate(dialog);
    await press(dialog);
    await close;
    await vi.waitFor(() => expect(reads()).toBe(2));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    expect(text(card.shadowRoot!.querySelector("[data-test=certificate-installed]"))).toBe(
      "Installed. AEAT answered a check with this certificate at 13:05. The next filing will use it.",
    );
  });

  it("on installed then a failed re-read, the card shows a load failure and the dialog stays closed", async () => {
    const { card, dialog, request, persist, reads } = await open({
      reads: [
        async () => view(),
        async () => Promise.reject({ code: "connection.failed" }),
        async () => view(),
      ],
    });
    request.mockResolvedValueOnce(openedFile).mockResolvedValueOnce({ reason: "valid" });
    await filled(dialog);
    const close = closed(dialog);
    await validate(dialog);
    await press(dialog);
    await close;
    await vi.waitFor(() =>
      expect(text(card.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]"))).toBe(
        "Can't reach the box.",
      ),
    );
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    expect(card.shadowRoot!.querySelector("[data-test=certificate-installed]")).toBeNull();
    expect(card.shadowRoot!.querySelector("[data-test=certificate-action]")).toBeNull();
    await userEvent.click(card.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await expect.poll(reads).toBe(3);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("closes on Cancel without a request, and opens again with an empty form", async () => {
    const { card, dialog, install } = await open({});
    const close = closed(dialog);
    await userEvent.click(q(dialog, "[data-test=certificate-cancel]"));
    await close;
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    expect(install).not.toHaveBeenCalled();
    await userEvent.click(card.shadowRoot!.querySelector("[data-test=certificate-action]")!);
    await vi.waitFor(() =>
      expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).not.toBeNull(),
    );
    const again = card.shadowRoot!.querySelector(
      "dashboard-aeat-certificate-dialog",
    ) as AeatCertificateDialog;
    await again.updateComplete;
    expect(passField(again).value).toBe("");
    expect(save(again).disabled).toBe(false);
  });

  it("sends nothing when its disabled Save is clicked", async () => {
    const { dialog, install } = await open({});
    await press(dialog);
    expect(fileField(dialog).error).toBe(EMPTY_REQUIRED);
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    await choose(dialog, certificate());
    expect(passField(dialog).error).toBe(EMPTY_REQUIRED);
    expect(passField(dialog).shadowRoot!.querySelector("[data-error]")).toBeNull();
    save(dialog).click();
    await dialog.updateComplete;
    expect(install).not.toHaveBeenCalled();
  });

  it("goes back to an enabled Continue when the chosen file is taken away", async () => {
    const { dialog } = await open({});
    await choose(dialog, certificate());
    expect(save(dialog).disabled).toBe(false);
    const input = fileField(dialog).shadowRoot!.querySelector<HTMLInputElement>("input")!;
    input.files = new DataTransfer().files;
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await dialog.updateComplete;
    expect(save(dialog).disabled).toBe(false);
    expect(save(dialog).variant).toBe("primary");
  });

  it.each([
    [
      "answers",
      (settle: Settle) =>
        settle.resolve({
          outcome: "installed",
          reason: "installed",
          details: { checkedAt: "2026-10-18T11:05:00.000Z" },
        }),
    ],
    ["fails", (settle: Settle) => settle.reject({ code: "connection.failed" })],
  ])("drops a request that %s after the dialog left the page", async (_name, finish) => {
    let settle!: Settle;
    const { card, dialog, install } = await open({
      install: () => new Promise((resolve, reject) => (settle = { resolve, reject })),
    });
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    const installed = vi.fn();
    dialog.addEventListener("venue-identity-changed", installed);
    dialog.remove();
    finish(settle);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(installed).not.toHaveBeenCalled();
    expect(card.shadowRoot!.querySelector("[data-test=certificate-installed]")).toBeNull();
  });

  it("saves on Enter in the password field", async () => {
    const { dialog, install } = await open({
      install: async () => ({ outcome: "refused", reason: "unreadable", field: "file" }),
    });
    await filled(dialog);
    const inner = passField(dialog).shadowRoot!.querySelector("input")!;
    inner.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(1));
  });

  it("shows and hides the password", async () => {
    const { dialog } = await open({});
    const field = passField(dialog);
    const native = field.shadowRoot!.querySelector("input")!;
    const reveal = field.shadowRoot!.querySelector("wt-button")!;
    expect(reveal.closest("slot")?.name).toBe("end");
    expect(reveal.getAttribute("aria-label")).toBe("Show certificate password");
    await userEvent.click(reveal);
    await field.updateComplete;
    expect(native.type).toBe("text");
    expect(reveal.getAttribute("aria-label")).toBe("Hide certificate password");
    await userEvent.click(reveal);
    await field.updateComplete;
    expect(native.type).toBe("password");
  });

  it("re-renders its words and the guides on a locale switch", async () => {
    const { dialog } = await open({});
    await choose(dialog, new File([new Uint8Array(1536)], "bar-lucia-2026.p12"));
    setLocale("es");
    await dialog.updateComplete;
    await fileField(dialog).updateComplete;
    expect(fileField(dialog).shadowRoot!.querySelector(".size")!.textContent).toBe("2 kB");
    expect(q(dialog, "wt-modal").getAttribute("heading")).toBe("Cambiar datos fiscales");
    expect(passField(dialog).label).toBe("Contraseña del certificado");
    expect(text(q(dialog, ".guide-link"))).toBe("Dónde encontrar tu certificado");
  });
});

describe("certificate check self-service choices", () => {
  const refusals: Array<[string, InstallAnswerView]> = [
    ["an HTTP error", { outcome: "refused", reason: "aeat_http" }],
    ["unexpected failure", { outcome: "refused", reason: "check_failed" }],
    ["unknown reason", { outcome: "refused", reason: "future_reason" }],
  ];

  describe.each(["en", "es"])("%s", (language) => {
    it.each(refusals)(
      "%s: offers retry and a corrected certificate without a referral",
      async (_name, refusal) => {
        setLocale(language);
        const { card, dialog, request, persist, reads } = await open({
          reads: [
            async () => view(),
            async () =>
              view({
                revision: "rev-2",
                installed: { ...view().installed!, organisation: "Renewed Company" },
              }),
          ],
        });
        request
          .mockResolvedValueOnce(openedFile)
          .mockResolvedValueOnce(refusal)
          .mockResolvedValueOnce(refusal)
          .mockResolvedValueOnce(openedFile)
          .mockResolvedValueOnce({ reason: "valid" });
        await filled(dialog);
        await press(dialog);
        await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
        await press(dialog);
        const fallback =
          language === "en"
            ? "Request unsuccessful, please try again."
            : "No se pudo completar la solicitud. Inténtalo de nuevo.";
        const sentence =
          refusal.reason === "aeat_http"
            ? language === "en"
              ? "AEAT answered with an error."
              : "La AEAT ha respondido con un error."
            : fallback;
        const refused = () =>
          vi.waitFor(() =>
            expect(actions(dialog).error || text(q(dialog, "[role=status]"))).toContain(sentence),
          );
        await refused();
        expect(text(save(dialog))).toBe(t("aeat_certificate.validate.again"));
        await press(dialog);
        await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(4));
        expect(request.mock.calls[3]![2]).toEqual(request.mock.calls[2]![2]);
        await refused();
        await userEvent.click(q(dialog, "[slot=cancel]"));
        await userEvent.click(q(dialog, "[slot=cancel]"));
        expect(fileField(dialog).files[0]?.name).toBe("bar-lucia-2026.p12");
        expect(passField(dialog).value).toBe(" cert pass 9 ");
        expect(persist).not.toHaveBeenCalled();
        const replacement = new File([new Uint8Array([1, 2, 3])], "replacement.p12");
        await choose(dialog, replacement);
        expect(passField(dialog).value).toBe("");
        await type(dialog, " cert pass 9 ");
        const close = closed(dialog);
        await validate(dialog);
        await press(dialog);
        await close;
        expect(persist.mock.calls[0]![0].certificate).toEqual({
          pfxBase64: "AQID",
          passphrase: " cert pass 9 ",
          expectedRevision: "rev-1",
        });
        await vi.waitFor(() => expect(reads()).toBe(2));
        expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
        expect(text(card.shadowRoot!.querySelector("dd[data-test=issued-to]"))).toBe(
          "Renewed Company",
        );
      },
    );

    it("Cancel stops after a failed check without submitting another certificate", async () => {
      setLocale(language);
      const { card, dialog, install, reads } = await open({
        install: async () => ({ outcome: "refused", reason: "check_failed" }),
      });
      await filled(dialog);
      await press(dialog);
      const sentence =
        language === "en"
          ? "Request unsuccessful, please try again."
          : "No se pudo completar la solicitud. Inténtalo de nuevo.";
      await vi.waitFor(() => expect(actions(dialog).error).toBe(sentence));
      expect(text(q(dialog, "[data-test=certificate-cancel]"))).toBe(
        t("aeat_certificate.dialog.cancel"),
      );
      const close = closed(dialog);
      await userEvent.click(q(dialog, "[data-test=certificate-cancel]"));
      await close;
      expect(card.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
      expect(install).toHaveBeenCalledTimes(1);
      expect(reads()).toBe(1);
      expect(text(card.shadowRoot!.querySelector("dd[data-test=issued-to]"))).toBe(
        view().installed!.organisation,
      );
    });
  });
});

it("shows a personal holder on the card and keeps the saved name in Change", async () => {
  const holder = { kind: "person" as const, legalName: "Sample Alex", taxId: "12345678Z" };
  const installed = {
    ...view().installed!,
    organisation: null,
    taxId: null,
    taxIdMatches: null,
    holder,
    nameDiffers: true,
  };
  const reads = [async () => view({ installed })];
  const { card, dialog } = await open({ details: true, taxId: holder.taxId, reads });
  const row = (key: string) => text(card.shadowRoot!.querySelector(`dd[data-test=${key}]`));
  expect.soft(row("issued-to")).toBe(holder.legalName);
  expect.soft(row("tax-id")).toBe(holder.taxId);
  expect.soft(card.shadowRoot!.querySelector("dd[data-test=type]")).toBeNull();
  expect.soft(q(dialog, "dl")).toBeNull();
  expect.soft(passField(dialog).value).toBe("Bar");
  expect(save(dialog).disabled).toBe(true);
});

it("shows Valid until without Issued to when the installed holder is unknown", async () => {
  const installed = { ...view().installed!, organisation: null, taxId: null };
  const { dialog } = await open({ details: true, reads: [async () => view({ installed })] });
  expect(q(dialog, "dl")).toBeNull();
  expect(expiry(dialog).label).toBe("Valid until");
});

it.each([null, "Example"])(
  "Change lets the tax ID of a matching company without a holder be typed (%s)",
  async (organisation) => {
    const installed = { ...view().installed!, organisation, taxId: "B12345674" };
    const { dialog } = await open({ details: true, reads: [async () => view({ installed })] });
    expect(q(dialog, "dl")).toBeNull();
    expect(idField(dialog).disabled).toBe(false);
  },
);

it.each(["company", "person"] as const)(
  "Change shows the installed %s, whose tax ID is checked again once corrected",
  async (kind) => {
    const installed = {
      ...view().installed!,
      holder: { ...openedFile.holder, kind },
      stage: "expired" as const,
    };
    const { dialog, request, persist } = await open({
      details: true,
      reads: [async () => view({ installed })],
    });
    expect(q(dialog, "dl")).toBeNull();
    expect(expiry(dialog).error).toBe("Expired on 3 Oct 2027");
    expect(expiry(dialog).invalid).toBe(true);
    expect(passField(dialog).value).toBe("Bar");
    expect(idField(dialog).disabled).toBe(false);
    expect(idField(dialog).value).toBe("B12345674");
    expect([text(save(dialog)), save(dialog).disabled]).toEqual(["Save", true]);
    await typeId(dialog, "B87654323");
    expect([text(save(dialog)), save(dialog).disabled]).toEqual(["Validate certificate", false]);
    request.mockResolvedValueOnce({ reason: "valid" });
    await press(dialog);
    await vi.waitFor(() => expect(text(q(dialog, "[role=status] .word"))).toBe("Valid"));
    expect(request.mock.calls.at(-1)![2]).toEqual({ legalName: "Bar", taxId: "B87654323" });
    expect(persist).not.toHaveBeenCalled();
  },
);

it.each([true, false])("sign-in keeps the typed details (installed: %s)", async (installed) => {
  const { dialog, request } = await open({ details: installed });
  dialog.permissionContinuation = permission().hook;
  const signIn = vi.spyOn(dialog.permissionContinuation, "signIn");
  if (!installed) request.mockResolvedValueOnce(openedFile);
  request.mockResolvedValueOnce({ reason: "valid" });
  if (!installed) {
    await filled(dialog);
    await press(dialog);
    await vi.waitFor(() => expect(fileField(dialog)).toBeNull());
  }
  await type(dialog, "My bar");
  await typeId(dialog, "B87654323");
  await press(dialog);
  await vi.waitFor(() => expect(text(save(dialog))).toBe("Save"));
  await press(dialog);
  await vi.waitFor(() => expect(signIn).toHaveBeenCalled());
  expect(signIn.mock.calls[0]![0].handOver?.value).toEqual({
    step: installed ? "details" : "file",
    edits: { legalName: "My bar", taxId: "B87654323" },
  });
});

it("corrects the Preparation ID before there is a certificate", async () => {
  const empty = async () => ({ ...savedCard, revision: null });
  const { dialog, persist } = await open({ details: true, reads: [empty] });
  const id = q<HTMLElementTagNameMap["wt-input"]>(dialog, "[name=taxId]");
  expect(id.disabled).toBe(false);
  await userEvent.fill(id.shadowRoot!.querySelector("input")!, "");
  await press(dialog);
  expect(persist).not.toHaveBeenCalled();
  expect(id.error).toBe(EMPTY_REQUIRED);
  await vi.waitFor(() => expect(dialog.shadowRoot!.activeElement).toBe(id));
  await userEvent.fill(id.shadowRoot!.querySelector("input")!, "B98765432");
  await press(dialog);
  await vi.waitFor(() => expect(persist.mock.calls[0]?.[0].taxId).toBe("B98765432"));
});

it.each(["live", "preparation", "demo"] as const)("%s adviser check", async (mode) => {
  const { dialog, request } = await open({});
  dialog.taxWindow.mode = mode;
  const holder = { kind: "person", legalName: "Alex", taxId: "12345678Z" };
  request
    .mockResolvedValueOnce({ ...openedFile, holder })
    .mockResolvedValueOnce({ reason: "valid" });
  await filled(dialog);
  await validate(dialog);
  await vi.waitFor(() => expect(text(q(dialog, "[role=status]"))).toContain("Valid"));
  const check = request.mock.calls.find(([url]) => url.endsWith("/check"));
  expect(check?.[2]).toMatchObject({ taxId: "B12345674" });
});

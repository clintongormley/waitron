import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, nothing, render, type LitElement } from "lit";
import { createRef } from "lit/directives/ref.js";
import { applyTokens } from "@waitron/ui";
import {
  currentLocale,
  setLocale,
  type DashboardModuleContext,
  type GoLiveCertificateRow,
  type GoLiveCertificateRowState,
} from "@waitron/dashboard-kit";
import { held, permission, taxWindow } from "../../test/certificate-window-fixtures.js";
import type { CertificateCardView } from "./client.js";
import { TAX_WINDOW } from "./certificate-dialog.js";
import { VALIDATE_WINDOW } from "./certificate-validate.js";
import { VERIFACTU_DASHBOARD } from "./index.js";

type Installed = NonNullable<CertificateCardView["installed"]>;
const company = { kind: "company", legalName: "Casa Delgado S.L.", taxId: "B12345674" } as const;
const good: Installed = {
  kind: "representante",
  holder: company,
  nameDiffers: false,
  organisation: "Casa Delgado S.L.",
  taxId: "B12345674",
  taxIdMatches: true,
  issuer: "FNMT-RCM",
  validFrom: "2026-03-14T09:00:00.000Z",
  validUntil: "2028-03-14T09:00:00.000Z",
  daysLeft: 428,
  stage: null,
  installedAt: "2026-12-16T10:20:00.000Z",
  checkedAt: "2026-12-16T10:19:00.000Z",
  source: "dashboard",
  installedByName: "Marta Puig",
  lastAcceptedAt: null,
};
const card = (over: Partial<Installed> = {}) => ({
  revision: "1" as string | null,
  timeZone: "Europe/Madrid",
  installed: { ...good, ...over } as Installed | null,
});
const none = { ...card(), revision: null, installed: null };
const noRecord = { ...card(), installed: null };
const ending = {
  stage: "urgent",
  validUntil: "2027-01-20T09:00:00.000Z",
  daysLeft: 9,
} as const;
const expired = { stage: "expired", validUntil: "2027-01-03T09:00:00.000Z", daysLeft: -8 } as const;
const refused = { notAcceptedAt: "2027-01-11T09:00:00.000Z" };
const otherTaxId = { taxId: "B87654321", taxIdMatches: false };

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
  render(nothing, host);
  host.remove();
  setLocale(locale);
});

async function draw(
  over: Partial<GoLiveCertificateRowState> = {},
  ctx: Partial<DashboardModuleContext> = {},
) {
  const part = createRef<GoLiveCertificateRow>();
  const openWindow = vi.fn(taxWindow);
  const handle = VERIFACTU_DASHBOARD.goLiveCertificate!.create({
    request: vi.fn() as never,
    taxWindow: openWindow,
    ...ctx,
  });
  const readAgain = vi.fn<GoLiveCertificateRowState["readAgain"]>(async () => {});
  const openFailed = vi.fn();
  let state: GoLiveCertificateRowState = {
    certificate: card(),
    legalName: "Casa Delgado S.L.",
    taxId: "B12345674",
    busy: false,
    installed: false,
    readAgain,
    openFailed,
    opened: () => {},
    ...over,
  };
  let main = true;
  const again = async (next: Partial<GoLiveCertificateRowState> = {}, button = main) => {
    state = { ...state, ...next };
    main = button;
    render(
      html`${main ? html`<button id="main">Change</button>` : nothing}${handle.render(state, part)}`,
      host,
    );
    await (part.value as unknown as { updateComplete: Promise<boolean> }).updateComplete;
  };
  await again();
  const find = <T extends Element = HTMLElement>(selector: string) =>
    part.value!.shadowRoot!.querySelector<T>(selector);
  return {
    part: part.value as GoLiveCertificateRow & LitElement & { view: GoLiveCertificateRowState },
    again,
    find,
    openWindow,
    readAgain,
    openFailed,
    needed: () => handle.needed(state),
    main: () => host.querySelector<HTMLElement>("#main")!,
    replace: () => find<HTMLElementTagNameMap["wt-button"]>("[data-test=certificate-replace]"),
    window: () =>
      find<HTMLElementTagNameMap["dashboard-aeat-certificate-dialog"]>(
        "dashboard-aeat-certificate-dialog",
      ),
  };
}
type Drawn = Awaited<ReturnType<typeof draw>>;
const text = (node: Element | null) => node?.textContent!.replace(/\s+/g, " ").trim() ?? null;
const value = ({ find }: Drawn) => text(find(".value"));
const bad = ({ find }: Drawn) => text(find(".bad"));
const amber = ({ find }: Drawn) => text(find("wt-banner"));
const green = ({ find }: Drawn) => text(find("[role=status] .status"));
const issuedTo = ({ find }: Drawn) => text(find(".issued-to"));

const fiscalTest = (code: string) => ({
  code: "go_live.refused",
  params: { reason: "fiscal_test", status: "rejected", rejectionCodes: [code] },
});
const unreadable = { code: "setup.certificate_refused", params: { reason: "unreadable" } };
const pressed = { taxId: "B12345674", certificateRevision: "1" };

it.each([
  ["good", card(), "Valid until 14 Mar 2028"],
  // The box says whether it is valid yet: the browser's own clock may be behind.
  [
    "good by the box's clock",
    card({ validFrom: "2099-03-14T09:00:00.000Z" }),
    "Valid until 14 Mar 2028",
  ],
  ["30 days from its end", card({ stage: "warning" }), "Valid until 14 Mar 2028"],
  ["not recorded", noRecord, "not recorded"],
])("shows a certificate that is %s, with Replace certificate in its row", async (...row) => {
  const drawn = await draw({ certificate: row[1] });
  expect(text(drawn.find(".caption"))).toBe("AEAT certificate");
  expect(value(drawn)).toBe(row[2]);
  expect(bad(drawn)).toBeNull();
  expect(text(drawn.replace())).toBe("Replace certificate");
  expect(drawn.replace()!.variant).toBe("secondary");
  expect(drawn.needed()).toBeUndefined();
});

it.each([
  [ending, "Expires on 20 Jan 2027 · 9 days left"],
  [
    { stage: "urgent", validUntil: "2027-01-12T09:00:00.000Z", daysLeft: 1 } as const,
    "Expires tomorrow, 10:00",
  ],
])(
  "shows in red that it ends soon, and what then happens, but stops nothing",
  async (over, line) => {
    const drawn = await draw({ certificate: card(over) });
    expect(bad(drawn)).toBe(line);
    expect(text(drawn.find("p.under"))).toBe(
      "After that, sales continue, but are not sent to the tax agency until a new one is installed.",
    );
    expect(text(drawn.replace())).toBe("Replace certificate");
    expect(drawn.needed()).toBeUndefined();
  },
);

it.each([
  ["expired", card(expired), undefined, "Expired on 3 Jan 2027"],
  [
    "refused by the agency",
    card(refused),
    undefined,
    "Not accepted by the tax agency on 11 Jan 2027. It gave no reason.",
  ],
  ["for another tax ID", card(otherTaxId), undefined, "For tax ID B87654321, not B12345674"],
  [
    "not valid yet",
    card({ validFrom: "2026-05-14T09:00:00.000Z", notYetValid: true }),
    undefined,
    "Valid only from 14 May 2026",
  ],
  [
    "refused for the tax ID in the last run",
    card(),
    { error: fiscalTest("4112"), pressed },
    "Cannot be used for tax ID B12345674",
  ],
  [
    "unusable in the last run",
    card(),
    { error: unreadable, pressed },
    "This certificate cannot be used",
  ],
  [
    "unusable in the last run, without a record",
    noRecord,
    { error: unreadable, pressed },
    "This certificate cannot be used",
  ],
  [
    "unusable in a last run whose press is not known",
    card(),
    { error: fiscalTest("4112") },
    "Cannot be used for tax ID B12345674",
  ],
  // What the box reads in the certificate says more.
  [
    "unusable in the last run and for another tax ID",
    card(otherTaxId),
    { error: unreadable, pressed },
    "For tax ID B87654321, not B12345674",
  ],
])("asks for another in the main button alone when it is %s", async (...row) => {
  const [, certificate, failure, line] = row;
  const drawn = await draw({ certificate, failure });
  expect(value(drawn)).toBe(line);
  expect(bad(drawn)).toBe(line);
  expect(drawn.replace()).toBeNull();
  expect(drawn.needed()).toBe("Replace certificate");
});

it("says there is none in ordinary ink, and the main button installs one", async () => {
  const drawn = await draw({ certificate: none });
  expect(value(drawn)).toBe(
    "No certificate installed. The box needs one to send your sales to the tax agency.",
  );
  expect(bad(drawn)).toBeNull();
  expect(drawn.replace()).toBeNull();
  expect(drawn.needed()).toBe("Install certificate");
});

it.each([
  ["about something else", { error: fiscalTest("4104"), pressed }],
  [
    "about a certificate since replaced",
    { error: unreadable, pressed: { ...pressed, certificateRevision: "0" } },
  ],
  [
    "about having had no certificate",
    { error: unreadable, pressed: { ...pressed, certificateRevision: null } },
  ],
  [
    "about a certificate that the agency has accepted since",
    { error: fiscalTest("4112"), pressed: { ...pressed, certificateAccepted: true as const } },
  ],
])("forgets a failed run %s", async (_what, failure) => {
  const drawn = await draw({ failure });
  expect(value(drawn)).toBe("Valid until 14 Mar 2028");
  expect(drawn.needed()).toBeUndefined();
});

it("ends a refusal for the tax ID once the tax ID is corrected, and no other refusal", async () => {
  const drawn = await draw({ failure: { error: fiscalTest("4112"), pressed }, taxId: "B87654321" });
  expect(value(drawn)).toBe("Valid until 14 Mar 2028");
  expect(drawn.needed()).toBeUndefined();
  expect(text(drawn.replace())).toBe("Replace certificate");
  await drawn.again({ failure: { error: unreadable, pressed } });
  expect(bad(drawn)).toBe("This certificate cannot be used");
  expect(drawn.needed()).toBe("Replace certificate");
});

const otherCompany = {
  nameDiffers: true,
  holder: { ...company, legalName: "DELGADO HOSTELERÍA S.L." },
};
const noTaxId = {
  taxId: null,
  taxIdMatches: null,
  nameDiffers: true,
  holder: { ...company, legalName: "DELGADO HOSTELERÍA S.L.", taxId: null },
};
const person = {
  organisation: null,
  taxId: null,
  taxIdMatches: null,
  nameDiffers: true,
  holder: { kind: "person", legalName: "PUIG DELGADO MARTA", taxId: "12345678Z" } as const,
};

it.each([
  [
    otherCompany,
    "The certificate is in a different name, DELGADO HOSTELERÍA S.L., but has the same tax ID. You can go live, and Casa Delgado S.L. will be the name on your invoices.",
    null,
  ],
  [
    noTaxId,
    "The certificate is in a different name, DELGADO HOSTELERÍA S.L., and shows no tax ID. You can go live, and Casa Delgado S.L. will be the name on your invoices.",
    null,
  ],
  [person, null, "Issued to PUIG DELGADO MARTA"],
])(
  "with a certificate that works, two names are never shown without a line",
  async (who, strip, line) => {
    for (const stage of [{}, { stage: "warning" } as const, ending]) {
      const drawn = await draw({ certificate: card({ ...who, ...stage }) });
      expect([amber(drawn), issuedTo(drawn)]).toEqual([strip, line]);
      expect(drawn.needed()).toBeUndefined();
      const same = await draw({ certificate: card({ ...who, ...stage, nameDiffers: false }) });
      expect([amber(same), issuedTo(same)]).toEqual([null, null]);
    }
  },
);

it.each([
  ["expired", expired, undefined],
  ["refused", refused, undefined],
  ["not valid yet", { notYetValid: true } as const, undefined],
  ["unusable in the last run", {}, { error: unreadable, pressed }],
])("with a certificate that is %s, its red line stands alone", async (_state, over, failure) => {
  for (const who of [otherCompany, noTaxId, person]) {
    const drawn = await draw({ certificate: card({ ...who, ...over }), failure, installed: true });
    expect(bad(drawn)).not.toBeNull();
    expect([amber(drawn), issuedTo(drawn), green(drawn)]).toEqual([null, null, null]);
  }
});

it("never splits a date or the days left over two lines", async () => {
  const raw = ({ find }: Drawn) => find(".value")!.textContent;
  expect(raw(await draw())).toContain("Valid until 14\u00a0Mar\u00a02028");
  const soon = await draw({ certificate: card(ending) });
  expect(raw(soon)).toContain("Expires on 20\u00a0Jan\u00a02027 · 9\u00a0days\u00a0left");
  const over = await draw({ certificate: card(expired) });
  expect(raw(over)).toContain("Expired on 3\u00a0Jan\u00a02027");
  const not = await draw({ certificate: card(refused) });
  expect(raw(not)).toContain("on 11\u00a0Jan\u00a02027. It gave");
});

it("puts the green strip above the amber one until the page takes it away", async () => {
  const drawn = await draw({ certificate: card(otherCompany) });
  expect(green(drawn)).toBeNull();
  await drawn.again({ installed: true });
  expect(green(drawn)).toBe("Installed. AEAT accepted this certificate.");
  const banner = drawn.find("wt-banner")!;
  expect(banner.getAttribute("role")).toBe("status");
  const strip = drawn.find(".status")!;
  expect(banner.getBoundingClientRect().top - strip.getBoundingClientRect().bottom).toBe(8);
  await drawn.again({ installed: false });
  expect(green(drawn)).toBeNull();
});

it.each([
  ["the box has no record of it", noRecord],
  ["AEAT was not asked about it", card({ checkedAt: undefined })],
])("does not say AEAT accepted it when %s", async (_why, certificate) => {
  expect(green(await draw({ certificate, installed: true }))).toBeNull();
});

it("draws no row for an agency that takes no certificate, and still opens the window", async () => {
  const drawn = await draw({ certificate: null, installed: true });
  expect(drawn.find("*:not(style)")).toBeNull();
  expect(drawn.needed()).toBeUndefined();
  await drawn.part.open("details", drawn.main());
  const dialog = drawn.window()!;
  expect([dialog.startDetails, dialog.revision, dialog.savedCard]).toEqual([true, null, undefined]);
});

const change = (drawn: Drawn, name = "venue-identity-changed", detail?: object) =>
  drawn.window()!.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
async function close(drawn: Drawn) {
  drawn.window()!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(drawn.window()).toBeNull());
}

it("opens the window at the details for Change, where another certificate can be chosen", async () => {
  const drawn = await draw();
  await drawn.part.open("details", drawn.main());
  const dialog = drawn.window()!;
  await vi.waitFor(() =>
    expect(dialog.shadowRoot!.querySelector("wt-input[name=legalName]")).not.toBeNull(),
  );
  const choose = dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-certificate]")!;
  expect(text(choose)).toBe("Replace certificate");
  await userEvent.click(choose);
  await vi.waitFor(() => expect(dialog.shadowRoot!.querySelector("wt-file-input")).not.toBeNull());
});

it("lets a tax ID that AEAT refused be corrected under Change, with the certificate installed", async () => {
  const request = vi.fn(async () => ({ reason: "valid" }));
  const drawn = await draw({}, { request: request as never });
  await drawn.part.open("details", drawn.main());
  const root = drawn.window()!.shadowRoot!;
  const id = () => root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=taxId]")!;
  await vi.waitFor(() => expect(id()?.disabled).toBe(false));
  await userEvent.fill(id().shadowRoot!.querySelector("input")!, "B87654323");
  const save = root.querySelector<HTMLElement>("[data-test=certificate-save]")!;
  expect(text(save)).toBe("Validate certificate");
  await userEvent.click(save);
  await vi.waitFor(() => expect(text(root.querySelector("[role=status] .word"))).toBe("Valid"));
  expect(request).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/check$/),
    "POST",
    expect.objectContaining({ taxId: "B87654323" }),
    expect.anything(),
  );
});

it("opens one window at the file for Replace certificate, however often it is pressed", async () => {
  const waiting = held<Awaited<ReturnType<typeof taxWindow>>>();
  const openWindow = vi.fn(() => waiting.promise);
  const drawn = await draw({}, { taxWindow: openWindow });
  await userEvent.click(drawn.replace()!);
  await vi.waitFor(() => expect(drawn.replace()!.loading).toBe(true));
  await drawn.part.open("details", drawn.main());
  waiting.resolve(await taxWindow());
  await vi.waitFor(() =>
    expect(drawn.window()!.shadowRoot!.querySelector("wt-file-input")).not.toBeNull(),
  );
  expect(openWindow).toHaveBeenCalledTimes(1);
  expect(drawn.replace()!.loading).toBe(false);
});

it("cannot be pressed while the page is busy", async () => {
  expect((await draw({ busy: true })).replace()!.disabled).toBe(true);
});

it("gives the page the reason when the window cannot open", async () => {
  const error = { code: "connection.failed" };
  const drawn = await draw({}, { taxWindow: () => Promise.reject(error) });
  await drawn.part.open("details", drawn.main());
  expect(drawn.openFailed).toHaveBeenCalledExactlyOnceWith(error);
  expect(drawn.window()).toBeNull();
  await vi.waitFor(() => expect(drawn.replace()!.loading).toBe(false));
});

it("opens nothing on a page that was left while the window was being read", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const waiting = held<Awaited<ReturnType<typeof taxWindow>>>();
    const drawn = await draw({}, { taxWindow: () => waiting.promise });
    const { part } = drawn;
    const opening = part.open("details", drawn.main());
    render(nothing, host);
    waiting[settle](await taxWindow());
    await opening;
    host.append(part);
    await part.updateComplete;
    expect(part.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")).toBeNull();
    part.remove();
    expect(drawn.openFailed).not.toHaveBeenCalled();
  }
});

it("asks the page to read once, when the window closes, whatever changed under it", async () => {
  const drawn = await draw();
  await drawn.part.open("file", drawn.main());
  change(drawn);
  change(drawn, "aeat-certificate-changed");
  change(drawn, "venue-identity-changed", { replaced: true });
  await drawn.part.updateComplete;
  expect(drawn.window()).not.toBeNull();
  expect(drawn.readAgain).not.toHaveBeenCalled();
  await close(drawn);
  expect(drawn.readAgain).toHaveBeenCalledExactlyOnceWith(true);

  await drawn.part.open("file", drawn.main());
  change(drawn);
  await close(drawn);
  expect(drawn.readAgain).toHaveBeenLastCalledWith(false);

  await drawn.part.open("file", drawn.main());
  await close(drawn);
  expect(drawn.readAgain).toHaveBeenCalledTimes(2);
});

it("lets the Dashboard hear a saved name at once", async () => {
  const heard = vi.fn();
  document.addEventListener("venue-identity-changed", heard, { once: true });
  const drawn = await draw();
  await drawn.part.open("details", drawn.main());
  change(drawn);
  expect(heard).toHaveBeenCalledTimes(1);
});

it("keeps in the window the certificate it was opened with", async () => {
  const drawn = await draw();
  await drawn.part.open("file", drawn.main());
  await drawn.again({ certificate: { ...card(), revision: "2" } });
  expect(drawn.window()!.revision).toBe("1");
  expect(drawn.window()!.savedCard!.revision).toBe("1");
});

const focused = (drawn: Drawn) => [
  document.activeElement === drawn.main(),
  drawn.part.shadowRoot!.activeElement === drawn.replace(),
];

it("gives the focus back to the button that opened the window, after the reading", async () => {
  const reading = held<void>();
  const drawn = await draw({ readAgain: () => reading.promise });
  await drawn.part.open("details", drawn.main());
  change(drawn);
  await close(drawn);
  drawn.replace()!.focus();
  reading.resolve();
  await vi.waitFor(() => expect(focused(drawn)).toEqual([true, false]));
});

it("gives it to Replace certificate when the button that opened the window is gone", async () => {
  const drawn: Drawn = await draw({
    certificate: none,
    readAgain: () => drawn.again({ certificate: card() }, false),
  });
  await drawn.part.open("file", drawn.main());
  change(drawn, "venue-identity-changed", { replaced: true });
  await close(drawn);
  await vi.waitFor(() => expect(drawn.part.shadowRoot!.activeElement).toBe(drawn.replace()));
});

it("asks for a sign-in before Replace certificate when the right is gone", async () => {
  const { hook } = permission([]);
  const signIn = vi.spyOn(hook, "signIn");
  const drawn = await draw({}, { permissionContinuation: hook });
  await drawn.part.open("file", drawn.main());
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(drawn.window()).toBeNull();
});

it.each([
  ["file", false, undefined],
  [{ step: "file", edits: { legalName: "New" } }, false, { legalName: "New" }],
  [{ step: "details", edits: { legalName: "New" } }, true, { legalName: "New" }],
])("comes back to the window after a sign-in that started the page again: %o", async (...row) => {
  const [handed, details, edits] = row;
  const { hook } = permission();
  hook.takeHandOver = (key) => (key === TAX_WINDOW ? handed : undefined);
  const drawn = await draw({}, { permissionContinuation: hook });
  await vi.waitFor(() => expect(drawn.window()).not.toBeNull());
  expect(drawn.window()!.startDetails).toBe(details);
  expect(drawn.window()!.resumedEdits).toEqual(edits);
  await close(drawn);
  await vi.waitFor(() => expect(drawn.part.shadowRoot!.activeElement).toBe(drawn.replace()));
});

const validate = ({ find }: Drawn) =>
  find<HTMLElementTagNameMap["wt-button"]>("[data-test=certificate-validate]");
const checking = ({ find }: Drawn) =>
  find<HTMLElementTagNameMap["dashboard-aeat-certificate-validate"]>(
    "dashboard-aeat-certificate-validate",
  );
const inCheck = (drawn: Drawn, name: string) =>
  checking(drawn)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test=${name}]`,
  );
const leaveCheck = (drawn: Drawn) =>
  checking(drawn)!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));

it.each([
  ["the certificate", card(refused), undefined],
  ["the certificate for this tax ID", card(), { error: fiscalTest("4112"), pressed }],
  ["one the box has no record of", noRecord, { error: fiscalTest("4112"), pressed }],
])("offers to ask the tax agency again when it refused %s", async (_what, certificate, failure) => {
  const drawn = await draw({ certificate, failure });
  expect(text(validate(drawn))).toBe("Validate certificate");
  expect(validate(drawn)!.variant).toBe("secondary");
  expect(drawn.needed()).toBe("Replace certificate");
  await drawn.again({ busy: true });
  expect(validate(drawn)!.disabled).toBe(true);
});

it.each([
  ["it has expired", card({ ...expired, ...refused }), undefined],
  ["it is not valid yet", card({ ...refused, notYetValid: true }), undefined],
  ["it is another taxpayer's", card({ ...refused, ...otherTaxId }), undefined],
  ["the box cannot read it", card(), { error: unreadable, pressed }],
  ["it works", card(), undefined],
  ["there is none", none, undefined],
])("does not offer to ask again when %s", async (_why, certificate, failure) => {
  expect(validate(await draw({ certificate, failure }))).toBeNull();
});

it("puts the refusal under the label and the button on a phone, at full width", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const drawn = await draw({ certificate: card(refused) });
    const [label, button, line, row] = [".caption", "wt-button", ".value", ".action-row"].map(
      (selector) => drawn.find(selector)!.getBoundingClientRect(),
    );
    expect(button!.top).toBeLessThan(label!.bottom);
    expect(line!.top).toBeGreaterThanOrEqual(button!.bottom);
    expect(line!.width).toBe(row!.width);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it("asks about the installed certificate, and the page reads once when the window closes", async () => {
  const request = vi.fn(async () => ({ reason: "valid" }));
  const drawn: Drawn = await draw(
    { certificate: card(refused), readAgain: () => drawn.again({ certificate: card() }) },
    { request: request as never },
  );
  const read = vi.spyOn(drawn.part.view, "readAgain");
  await userEvent.click(validate(drawn)!);
  await vi.waitFor(() => expect(inCheck(drawn, "validate")).not.toBeNull());
  await userEvent.click(inCheck(drawn, "validate")!);
  await vi.waitFor(() =>
    expect(text(checking(drawn)!.shadowRoot!.querySelector(".word"))).toBe("Valid"),
  );
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/management-api/fiscal-certificate/validate",
    "POST",
    { expectedRevision: "1" },
    expect.anything(),
  );
  expect(read).not.toHaveBeenCalled();
  // Drawing the page again must not take the answer away.
  await drawn.again();
  expect(text(checking(drawn)!.shadowRoot!.querySelector(".word"))).toBe("Valid");
  leaveCheck(drawn);
  await vi.waitFor(() => expect(value(drawn)).toBe("Valid until 14 Mar 2028"));
  expect(read).toHaveBeenCalledExactlyOnceWith(false);
  expect(checking(drawn)).toBeNull();
  expect(validate(drawn)).toBeNull();
  await vi.waitFor(() =>
    expect(text(drawn.part.shadowRoot!.activeElement)).toBe("Replace certificate"),
  );
});

it("gives the focus back to Validate certificate while the refusal stands", async () => {
  const drawn = await draw({ certificate: card(refused) });
  await userEvent.click(validate(drawn)!);
  await vi.waitFor(() => expect(checking(drawn)).not.toBeNull());
  leaveCheck(drawn);
  await vi.waitFor(() => expect(drawn.readAgain).toHaveBeenCalledExactlyOnceWith(false));
  await vi.waitFor(() => expect(drawn.part.shadowRoot!.activeElement).toBe(validate(drawn)));
});

it("opens the certificate's window from the check's own Replace certificate", async () => {
  const request = vi.fn(async () => ({ reason: "not_accepted" }));
  const drawn = await draw({ certificate: card(refused) }, { request: request as never });
  await userEvent.click(validate(drawn)!);
  await vi.waitFor(() => expect(inCheck(drawn, "validate")).not.toBeNull());
  await userEvent.click(inCheck(drawn, "validate")!);
  await vi.waitFor(() => expect(text(inCheck(drawn, "validate"))).toBe("Replace certificate"));
  await userEvent.click(inCheck(drawn, "validate")!);
  await vi.waitFor(() => expect(drawn.window()).not.toBeNull());
  expect(checking(drawn)).toBeNull();
  expect(drawn.window()!.startDetails).toBe(false);
  expect(drawn.readAgain).toHaveBeenCalledTimes(1);
});

it("reads again under the open window when the certificate was replaced meanwhile", async () => {
  const request = vi.fn(async () => Promise.reject({ code: "fiscal.certificate_changed" }));
  const next = { ...card(), revision: "2" };
  const drawn: Drawn = await draw(
    { certificate: card(refused), readAgain: () => drawn.again({ certificate: next }) },
    { request: request as never },
  );
  await userEvent.click(validate(drawn)!);
  await vi.waitFor(() => expect(inCheck(drawn, "validate")).not.toBeNull());
  await userEvent.click(inCheck(drawn, "validate")!);
  await vi.waitFor(() => expect(checking(drawn)!.card.revision).toBe("2"));
  await checking(drawn)!.updateComplete;
  expect(checking(drawn)!.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
    "The installed certificate changed.",
  );
});

it("closes the check when the certificate is gone, and does not open it again by itself", async () => {
  const drawn = await draw({ certificate: card(refused) });
  await userEvent.click(validate(drawn)!);
  await vi.waitFor(() => expect(checking(drawn)).not.toBeNull());
  await drawn.again({ certificate: none });
  expect(checking(drawn)).toBeNull();
  await drawn.again({ certificate: card(refused) });
  expect(checking(drawn)).toBeNull();
});

it("comes back to the check after a sign-in that started the page again", async () => {
  const { hook } = permission();
  hook.takeHandOver = (key) => (key === VALIDATE_WINDOW ? true : undefined);
  const drawn = await draw({ certificate: card(refused) }, { permissionContinuation: hook });
  await vi.waitFor(() => expect(checking(drawn)).not.toBeNull());
  render(nothing, host);
  const gone = await draw({ certificate: none }, { permissionContinuation: hook });
  await gone.part.updateComplete;
  expect(checking(gone)).toBeNull();
});

const WORDS: Record<string, [none: string, same: string, noId: string, who: string]> = {
  es: [
    "No hay ningún certificado instalado. El servidor necesita uno para enviar tus ventas a Hacienda.",
    "El certificado está a otro nombre, DELGADO HOSTELERÍA S.L., pero tiene el mismo NIF. Puedes pasar a En vivo, y Casa Delgado S.L. será el nombre que salga en tus facturas.",
    "El certificado está a otro nombre, DELGADO HOSTELERÍA S.L., y no muestra ningún NIF. Puedes pasar a En vivo, y Casa Delgado S.L. será el nombre que salga en tus facturas.",
    "Emitido a PUIG DELGADO MARTA",
  ],
  "ca-ES": [
    "No hi ha cap certificat instal·lat. El servidor en necessita un per enviar les teves vendes a l’Agència Tributària.",
    "El certificat està a un altre nom, DELGADO HOSTELERÍA S.L., però té el mateix NIF. Pots passar a En servei, i Casa Delgado S.L. serà el nom que surti a les teves factures.",
    "El certificat està a un altre nom, DELGADO HOSTELERÍA S.L., i no mostra cap NIF. Pots passar a En servei, i Casa Delgado S.L. serà el nom que surti a les teves factures.",
    "Titular: PUIG DELGADO MARTA",
  ],
  "ca-ES-valencia": [
    "No hi ha cap certificat instal·lat. El servidor en necessita un per a enviar les teues vendes a l’Agència Tributària.",
    "El certificat està a un altre nom, DELGADO HOSTELERÍA S.L., però té el mateix NIF. Pots passar a En servei, i Casa Delgado S.L. serà el nom que isca en les teues factures.",
    "El certificat està a un altre nom, DELGADO HOSTELERÍA S.L., i no mostra cap NIF. Pots passar a En servei, i Casa Delgado S.L. serà el nom que isca en les teues factures.",
    "Titular: PUIG DELGADO MARTA",
  ],
  "gl-ES": [
    "Non hai ningún certificado instalado. O servidor necesita un para enviar as túas vendas á Axencia Tributaria.",
    "O certificado está a outro nome, DELGADO HOSTELERÍA S.L., pero ten o mesmo NIF. Podes pasar a En servizo, e Casa Delgado S.L. será o nome que saia nas túas facturas.",
    "O certificado está a outro nome, DELGADO HOSTELERÍA S.L., e non mostra ningún NIF. Podes pasar a En servizo, e Casa Delgado S.L. será o nome que saia nas túas facturas.",
    "Emitido a nome de PUIG DELGADO MARTA",
  ],
  "eu-ES": [
    "Ez dago ziurtagiririk instalatuta. Waitron zerbitzariak bat behar du zure salmentak Zerga Agentziari bidaltzeko.",
    "Ziurtagiria beste izen batean dago (DELGADO HOSTELERÍA S.L.), baina IFZ bera du. «Zerbitzuan» modura pasa zaitezke, eta Casa Delgado S.L. izango da zure fakturetan agertuko den izena.",
    "Ziurtagiria beste izen batean dago (DELGADO HOSTELERÍA S.L.), eta ez du IFZrik erakusten. «Zerbitzuan» modura pasa zaitezke, eta Casa Delgado S.L. izango da zure fakturetan agertuko den izena.",
    "Titularra: PUIG DELGADO MARTA",
  ],
};

it.each(Object.entries(WORDS))(
  "changes its words with the page's language: %s",
  async (to, words) => {
    const drawn = await draw({ certificate: none });
    setLocale(to);
    await vi.waitFor(() => expect(value(drawn)).toBe(words[0]));
    await drawn.again({ certificate: card(otherCompany) });
    expect(amber(drawn)).toBe(words[1]);
    await drawn.again({ certificate: card(noTaxId) });
    expect(amber(drawn)).toBe(words[2]);
    await drawn.again({ certificate: card(person) });
    expect(issuedTo(drawn)).toBe(words[3]);
  },
);

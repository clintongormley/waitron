import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { html, render } from "lit";
import { createRef } from "lit/directives/ref.js";
import { EMPTY_REQUIRED, applyTokens } from "@waitron/ui";
import { currentLocale, setLocale, type GoLiveCertificatePart } from "@waitron/dashboard-kit";
import type { CertificateCardView } from "./client.js";
import { VERIFACTU_DASHBOARD } from "./index.js";

type Installed = NonNullable<CertificateCardView["installed"]>;
const good: Installed = {
  kind: "representante",
  organisation: "Casa Delgado S.L.",
  taxId: "B12345674",
  taxIdMatches: true,
  issuer: "FNMT-RCM",
  validFrom: "2026-03-14T09:00:00.000Z",
  validUntil: "2028-03-14T09:00:00.000Z",
  daysLeft: 428,
  stage: null,
  installedAt: "2026-12-16T10:20:00.000Z",
  source: "dashboard",
  installedByName: "Marta Puig",
  lastAcceptedAt: null,
};
const holding = (over: Partial<Installed> = {}) => ({
  revision: "1",
  timeZone: "Europe/Madrid",
  installed: { ...good, ...over },
});
const nothingHeld = { revision: null, timeZone: "Europe/Madrid", installed: null };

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

async function draw(certificate: unknown, pressed = false) {
  const ref = createRef<GoLiveCertificatePart>();
  const changed = vi.fn();
  const again = async (nowPressed: boolean) => {
    render(
      VERIFACTU_DASHBOARD.goLiveCertificate!.render(
        {
          certificate,
          legalName: "Casa Delgado S.L.",
          taxId: "B12345674",
          busy: false,
          pressed: nowPressed,
          changed,
        },
        html`<a href="/x">Between</a>`,
        ref,
      ),
      host,
    );
    await (ref.value as unknown as { updateComplete: Promise<boolean> }).updateComplete;
  };
  await again(pressed);
  const part = ref.value!;
  const find = <T extends Element>(selector: string) => part.shadowRoot!.querySelector<T>(selector);
  return { part, changed, again, find };
}
type Drawn = Awaited<ReturnType<typeof draw>>;
const text = (node: Element | null) => node?.textContent!.replace(/\s+/g, " ").trim() ?? null;
const held = ({ find }: Drawn) =>
  [...(find("dl")?.children ?? [])].map((row) => [text(row), row.classList.contains("bad")]);
const file = ({ find }: Drawn) => find<HTMLElementTagNameMap["wt-file-input"]>("wt-file-input");
const password = ({ find }: Drawn) => find<HTMLElementTagNameMap["wt-input"]>("wt-input");

async function fill(drawn: Drawn) {
  const native = (field: Element) => field.shadowRoot!.querySelector("input")!;
  await vi.waitFor(() => expect(native(password(drawn)!)).not.toBeNull());
  await userEvent.upload(native(file(drawn)!), new File(["xxx"], "live.p12"));
  await userEvent.fill(native(password(drawn)!), "secret");
}

const name = [
  ["AEAT certificate", false],
  ["Casa Delgado S.L.", false],
];

it.each([
  ["good", holding(), [["Valid until 14 Mar 2028", false]]],
  ["30 days from its end", holding({ stage: "warning" }), [["Valid until 14 Mar 2028", false]]],
  [
    "about to expire",
    holding({ stage: "urgent", validUntil: "2027-01-20T09:00:00.000Z", daysLeft: 9 }),
    [
      ["Expires on 20 Jan 2027 · 9 days left", true],
      [
        "After that, sales continue, but are not sent to the tax agency until a new one is installed.",
        false,
      ],
    ],
  ],
  [
    "on its last day but one",
    holding({ stage: "urgent", validUntil: "2027-01-12T09:00:00.000Z", daysLeft: 1 }),
    [
      ["Expires tomorrow, 10:00", true],
      [
        "After that, sales continue, but are not sent to the tax agency until a new one is installed.",
        false,
      ],
    ],
  ],
])("asks for no file while the one it holds is %s", async (_state, certificate, lines) => {
  const drawn = await draw(certificate, true);
  expect(held(drawn)).toEqual([...name, ...lines]);
  expect(file(drawn)).toBeNull();
  expect(password(drawn)).toBeNull();
  expect(drawn.part.failsOwnChecks).toBe(false);
  expect(await drawn.part.value()).toBeUndefined();
});

it.each([
  [
    "expired",
    holding({ stage: "expired", validUntil: "2027-01-03T09:00:00.000Z", daysLeft: -8 }),
    "Expired on 3 Jan 2027",
    "New certificate",
  ],
  [
    "refused",
    holding({ notAcceptedAt: "2027-01-11T09:00:00.000Z" }),
    "Not accepted by the tax agency on 11 Jan 2027. It gave no reason.",
    "Use another certificate",
  ],
  [
    "for another tax ID",
    holding({ taxId: "B87654321", taxIdMatches: false }),
    "For tax ID B87654321, not B12345674",
    "Use another certificate",
  ],
  [
    "not valid yet",
    holding({ validFrom: "2099-03-14T09:00:00.000Z" }),
    "Valid only from 14 Mar 2099",
    "Use another certificate",
  ],
])("needs a file and its password when the one it holds is %s", async (...row) => {
  const [, certificate, line, heading] = row;
  const drawn = await draw(certificate);
  expect(held(drawn)).toEqual([...name, [line, true]]);
  expect(text(drawn.find("h2"))).toBe(heading);
  expect(drawn.find("section > p")).toBeNull();
  expect(file(drawn)!.required).toBe(true);
  expect(password(drawn)!.required).toBe(true);
  expect(password(drawn)!.label).toBe("Certificate password");
  expect(drawn.part.failsOwnChecks).toBe(true);
  expect(file(drawn)!.error).toBe("");
  await drawn.again(true);
  expect(file(drawn)!.error).toBe(EMPTY_REQUIRED);
  expect(password(drawn)!.error).toBe(EMPTY_REQUIRED);
});

it("says whose certificate the box needs when it holds none, and gives what is typed", async () => {
  const drawn = await draw(nothingHeld);
  expect(held(drawn)).toEqual([]);
  expect(text(drawn.find("h2"))).toBe("AEAT certificate");
  expect(text(drawn.find("section > p"))).toBe(
    "The box needs the certificate of Casa Delgado S.L. to send your sales to the tax agency.",
  );
  expect(drawn.part.typed).toBe(false);
  await fill(drawn);
  expect(drawn.changed).toHaveBeenCalled();
  expect(drawn.part.typed).toBe(true);
  expect(drawn.part.failsOwnChecks).toBe(false);
  expect(await drawn.part.value()).toEqual({ pfxBase64: btoa("xxx"), passphrase: "secret" });
  drawn.part.clear();
  await vi.waitFor(() => expect(file(drawn)!.files).toEqual([]));
  expect(drawn.part.typed).toBe(false);
});

it("uses a certificate it holds no details of, without a file", async () => {
  const drawn = await draw({ ...nothingHeld, revision: "1" });
  expect(held(drawn)).toEqual([
    ["AEAT certificate", false],
    ["—", false],
  ]);
  expect(file(drawn)).toBeNull();
});

const refused = (params: Record<string, unknown>) => ({
  code: "setup.certificate_refused",
  params,
});

it.each([
  [
    { field: "passphrase", reason: "passphrase_wrong" },
    "",
    "This password does not open the file.",
  ],
  [{ field: "pfxBase64", reason: "expired" }, "This certificate has expired.", ""],
  [{ field: "pfxBase64", reason: "not_yet_valid" }, "This certificate is not valid yet.", ""],
  [{ field: "pfxBase64", reason: "no_private_key" }, "This file has no private key.", ""],
  [
    {
      field: "pfxBase64",
      reason: "other_taxpayer",
      certificateTaxId: "B87654321",
      taxId: "B12345674",
    },
    "This certificate is for tax ID B87654321, not B12345674.",
    "",
  ],
])(
  "puts the refusal %o under its field until that field changes",
  async (params, atFile, atPassword) => {
    const drawn = await draw(nothingHeld, true);
    await fill(drawn);
    expect(drawn.part.refuse(refused(params))).toBe(true);
    await vi.waitFor(() =>
      expect([file(drawn)!.error, password(drawn)!.error]).toEqual([atFile, atPassword]),
    );
    await fill(drawn);
    await userEvent.type(password(drawn)!.shadowRoot!.querySelector("input")!, "2");
    await vi.waitFor(() => expect([file(drawn)!.error, password(drawn)!.error]).toEqual(["", ""]));
  },
);

it("leaves a refusal about no field to the page", async () => {
  const none = await draw(nothingHeld);
  expect(none.part.refuse(refused({ field: "body", reason: "unavailable" }))).toBe(false);
  expect(none.part.refuse({ code: "go_live.refused", params: { field: "tax_id" } })).toBe(false);
  expect(none.part.refuse(null)).toBe(false);
});

it("draws the page's own link after the certificate it holds and before the fields", async () => {
  const drawn = await draw(holding({ stage: "expired" }));
  const order = [...drawn.part.shadowRoot!.children].map((node) => node.localName);
  expect(order).toEqual(["dl", "slot", "section"]);
  expect(text(drawn.part.querySelector("a"))).toBe("Between");
});

it("changes language with the page", async () => {
  const drawn = await draw(holding({ notAcceptedAt: "2027-01-11T09:00:00.000Z" }));
  setLocale("es");
  await vi.waitFor(() => expect(text(drawn.find("h2"))).toBe("Usar otro certificado"));
  expect(held(drawn)[2]).toEqual(["Hacienda no lo aceptó el 11 ene 2027. No dio el motivo.", true]);
});

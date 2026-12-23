import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { formatMoney, formatRecentDate } from "@waitron/shared";
import type { WtButton, WtDataTable, WtFormActions, WtInput } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import type { DashboardApi } from "../api/client.js";
import type { InvoiceCustomerSearchDto } from "../api/orders-api.js";
import type { DownloadedFile } from "@waitron/dashboard-kit";
import { codeMessage } from "../i18n/codes.js";
import type { InvoiceCustomerDialog } from "./invoice-customer-dialog.js";

const modules = import.meta.glob<typeof import("./invoice-customer-dialog.js")>(
  "./invoice-customer-dialog.ts",
);

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("en-GB");
});

// In neither date nor invoice-number order, so a re-sort of either kind changes the rows.
const THREE: InvoiceCustomerSearchDto = {
  groupId: "invoice-group",
  taxId: "12345678Z",
  invoices: [
    {
      invoice: "F1-2026-0011",
      saleId: "00000000-0000-4000-8000-000000000011",
      issueDay: "2026-09-30",
      issuedAt: "2026-09-30T09:05:00.000Z",
      name: "Jordi Puig",
      total: "7.05",
    },
    {
      invoice: "F1-2026-0020",
      saleId: "00000000-0000-4000-8000-000000000020",
      issueDay: "2026-03-02",
      issuedAt: "2026-03-02T10:15:00.000Z",
      name: "Jordi Puig",
      total: "12.50",
    },
    {
      invoice: "F1-2026-0003",
      saleId: "00000000-0000-4000-8000-000000000003",
      issueDay: "2026-05-19",
      issuedAt: "2026-05-19T18:40:00.000Z",
      name: "Puig Electrical Ltd",
      total: "240.00",
    },
  ],
};

async function mountDialog(
  find: (taxId: string) => Promise<InvoiceCustomerSearchDto>,
  theme?: "light" | "dark",
  download: (text: string, groupId: string) => Promise<DownloadedFile> = async () => FILE,
) {
  const load = modules["./invoice-customer-dialog.ts"];
  expect(load, "invoice customer dialog exists").toBeTypeOf("function");
  await load!();
  const api = {
    findCustomers: vi.fn(async (value: string) => {
      const result = await find(value);
      return { customers: result.invoices.length ? [result] : [] };
    }),
    downloadInvoiceCustomerData: vi.fn(download),
  } as unknown as DashboardApi;
  const mounted = await mountWidget<InvoiceCustomerDialog>(
    "dashboard-invoice-customer-dialog",
    { api, open: true },
    theme,
  );
  await mounted.el.updateComplete;
  return {
    ...mounted,
    find: vi.mocked(api.findCustomers),
    download: vi.mocked(api.downloadInvoiceCustomerData),
  };
}

const FILE: DownloadedFile = {
  blob: new Blob(["zip"], { type: "application/zip" }),
  fileName: "invoice-customer-12345678Z.zip",
};

function spyOnSaving() {
  const blobs: Blob[] = [];
  const create = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return "blob:invoice-customer";
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const links: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    links.push(this);
  });
  return { blobs, create, revoke, links };
}

function downloadButton(el: InvoiceCustomerDialog): WtButton | null {
  return el.shadowRoot!.querySelector<WtButton>("[data-test=download]");
}

async function pressDownload(el: InvoiceCustomerDialog): Promise<void> {
  downloadButton(el)!.click();
  await el.updateComplete;
}

const preparing = (el: InvoiceCustomerDialog) =>
  el.shadowRoot!.querySelector<HTMLElement>("[role=status][data-test=preparing]");
const refusal = (el: InvoiceCustomerDialog) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=refusal]");
const refusalText = (el: InvoiceCustomerDialog) =>
  refusal(el)?.querySelector(".form-message[role=alert]")?.textContent?.trim();

async function searched(el: InvoiceCustomerDialog): Promise<void> {
  await type(el, "es 12345678z");
  await press(el);
  await expect.poll(() => downloadButton(el)).not.toBeNull();
}

function pending<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function taxField(el: InvoiceCustomerDialog): WtInput {
  return el.shadowRoot!.querySelector<WtInput>("wt-input[name=taxId]")!;
}

function findButton(el: InvoiceCustomerDialog): WtButton {
  return el.shadowRoot!.querySelector<WtButton>("[data-test=find]")!;
}

async function type(el: InvoiceCustomerDialog, value: string): Promise<void> {
  const field = taxField(el);
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function press(el: InvoiceCustomerDialog): Promise<void> {
  findButton(el).click();
  await el.updateComplete;
}

async function bottomLine(el: InvoiceCustomerDialog): Promise<Element | null> {
  await el.updateComplete;
  return formMessageOf(el.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!);
}

async function bottomText(el: InvoiceCustomerDialog): Promise<string | undefined> {
  return (await bottomLine(el))?.textContent?.trim();
}

async function rows(el: InvoiceCustomerDialog): Promise<string[][]> {
  const table = el.shadowRoot!.querySelector<WtDataTable<unknown>>("wt-data-table");
  if (!table) return [];
  await table.updateComplete;
  return [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
    [...row.querySelectorAll("td")].map((cell) => cell.textContent!.trim()),
  );
}

it.each([true, false])(
  "links each result row only with invoice access (%s)",
  async (canInspect) => {
    const { el } = await mountDialog(async () => THREE);
    Object.assign(el, { canInspectInvoices: canInspect });
    await searched(el);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(await rows(el)).toHaveLength(3);
    const markers = table.shadowRoot!.querySelectorAll(
      "tbody td:last-child wt-icon[name=chevron-right]",
    );
    expect(markers).toHaveLength(canInspect ? 3 : 0);
    const openers = [...table.shadowRoot!.querySelectorAll("tbody a.row-activate")];
    expect(openers.map((opener) => opener.getAttribute("href"))).toEqual(
      canInspect
        ? [
            "/invoices/from/2026-09-30/to/2026-09-30/invoice/00000000-0000-4000-8000-000000000011",
            "/invoices/from/2026-03-02/to/2026-03-02/invoice/00000000-0000-4000-8000-000000000020",
            "/invoices/from/2026-05-19/to/2026-05-19/invoice/00000000-0000-4000-8000-000000000003",
          ]
        : [],
    );
    expect(openers.map((opener) => opener.getAttribute("aria-label"))).toEqual(
      canInspect
        ? ["Open invoice F1-2026-0011", "Open invoice F1-2026-0020", "Open invoice F1-2026-0003"]
        : [],
    );
  },
);

describe.each([
  ["en-GB", en],
  ["es-ES", es],
] as const)("in %s", (locale, words: Readonly<Record<StringKey, string>>) => {
  const mount = async (
    find: (taxId: string) => Promise<InvoiceCustomerSearchDto>,
    download?: (text: string, groupId: string) => Promise<DownloadedFile>,
  ) => {
    setLocale(locale);
    return mountDialog(find, undefined, download);
  };

  it("turns off autocorrect, the capital first letter and spellcheck on the tax number", async () => {
    const { el } = await mount(async () => THREE);
    await taxField(el).updateComplete;
    const input = taxField(el).shadowRoot!.querySelector("input")!;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
    ).toEqual(["none", "off", "false"]);
  });

  it("has just one search field", async () => {
    const { el } = await mount(async () => THREE);
    await expect.poll(() => taxField(el).shadowRoot!.activeElement?.tagName).toBe("INPUT");
    const fields = el.shadowRoot!.querySelectorAll(".fields [name]");
    expect(Array.from(fields, (field) => field.getAttribute("name"))).toEqual(["taxId"]);
  });

  it("keeps Find quiet and disabled while the field is empty, and primary once it has text", async () => {
    const { el } = await mount(async () => THREE);
    expect(findButton(el).disabled).toBe(true);
    expect(findButton(el).variant).toBe("secondary");
    expect(findButton(el).textContent!.trim()).toBe(words["invoice_customer.find"]);
    expect(taxField(el).label).toBe(words["invoice_customer.tax_id"]);
    expect(taxField(el).placeholder).toBe(words["invoice_customer.tax_id_hint"]);
    expect(taxField(el).required).toBe(true);
    await type(el, "12345678Z");
    expect(findButton(el).disabled).toBe(false);
    expect(findButton(el).variant).toBe("primary");
  });

  it.each(["", " "])(
    "says nothing and keeps Find quiet while the field holds only %j",
    async (typed) => {
      const { el } = await mount(async () => THREE);
      await type(el, typed);
      expect(taxField(el).error).toBe("");
      expect(await bottomLine(el)).toBeNull();
      expect(findButton(el).disabled).toBe(true);
      expect(findButton(el).variant).toBe("secondary");
    },
  );

  it("marks a short search only once Find is pressed, sends nothing, and clears the mark once fixed", async () => {
    const { el, find } = await mount(async () => THREE);
    await type(el, " a b ");
    expect(taxField(el).error).toBe("");
    expect(await bottomLine(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
    expect(findButton(el).variant).toBe("primary");
    await press(el);
    expect(taxField(el).error).toBe(words["invoice_customer.too_short"]);
    expect(taxField(el).error).not.toContain("20");
    expect(await bottomLine(el)).toBeNull();
    expect(find).not.toHaveBeenCalled();
    await expect.poll(() => taxField(el).shadowRoot!.activeElement?.tagName).toBe("INPUT");
    expect(findButton(el).disabled).toBe(true);
    expect(findButton(el).variant).toBe("secondary");
    await type(el, "12345678Z");
    expect(taxField(el).error).toBe("");
    expect(await bottomLine(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
    expect(findButton(el).variant).toBe("primary");
    await type(el, "a b");
    expect(taxField(el).error).toBe(words["invoice_customer.too_short"]);
    expect(findButton(el).disabled).toBe(true);
  });

  it("accepts a partial email address and refuses a list", async () => {
    const { el, find } = await mount(async () => THREE);
    await type(el, "alex@");
    await press(el);
    expect(find).toHaveBeenCalledExactlyOnceWith("alex@");
    await type(el, "a@example.org b@example.org");
    await press(el);
    expect(taxField(el).error).toBe(words["invoice_customer.multiple_at"]);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("appends the next page without replacing earlier downloads", async () => {
    const { el, find, download } = await mount(async () => THREE);
    const first = { ...THREE, groupId: "0.first" };
    const repeated = { ...THREE, groupId: "9.first" };
    const later = { ...THREE, groupId: "3.second" };
    find
      .mockResolvedValueOnce({ customers: [first], nextPage: 9 })
      .mockRejectedValueOnce({ code: "node.read_only" })
      .mockResolvedValueOnce({ customers: [repeated], nextPage: 3 })
      .mockResolvedValueOnce({ customers: [{ ...first, groupId: "3.first" }, later] });
    await type(el, "guest@site.test");
    await press(el);
    await expect.poll(() => downloadButton(el)).not.toBeNull();
    const announcements = () =>
      Array.from(el.shadowRoot!.querySelectorAll("[role=status]"), (node) =>
        node.textContent?.trim(),
      );
    expect.soft(announcements()).toEqual([words["invoice_customer.results_one"]]);
    const more = () => el.shadowRoot!.querySelector<WtButton>("[data-test=more-customers]");
    expect.soft(more()?.textContent?.trim()).toBe(words["invoice_customer.more_results"]);
    more()!.click();
    await expect
      .poll(() => more()?.parentElement?.querySelector("[role=alert]")?.textContent?.trim())
      .toBe(words["invoice_customer.read_only"]);
    expect(downloadButton(el)).not.toBeNull();
    more()!.click();
    const buttons = () => el.shadowRoot!.querySelectorAll<WtButton>("[data-test=download]");
    await expect.poll(() => buttons().length).toBe(2);
    expect(announcements()).toEqual([words["invoice_customer.results"].replace("{count}", "2")]);
    expect(find).toHaveBeenNthCalledWith(3, "guest@site.test", 9);
    expect(find).toHaveBeenLastCalledWith("guest@site.test", 3);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelectorAll("h3")[1]);
    expect(more()).toBeNull();
    spyOnSaving();
    buttons()[1]!.click();
    await expect.poll(() => download.mock.calls).toEqual([["guest@site.test", "3.second"]]);
  });

  it.each(["preparing", "failed"] as const)(
    "explains %s and lets staff search again",
    async (state) => {
      const { el, find } = await mount(async () => THREE);
      find.mockResolvedValueOnce({ state });
      await type(el, "Reed");
      await press(el);
      if (state === "failed")
        await expect.poll(() => bottomText(el)).toBe(words["invoice_customer.search_failed"]);
      else
        await expect
          .poll(() => el.shadowRoot!.querySelector('p[role="status"]')?.textContent?.trim())
          .toBe(words[`invoice_customer.search_${state}`]);
      expect(el.shadowRoot!.querySelector("[data-test=none]")).toBeNull();
      expect(downloadButton(el)).toBeNull();
      await press(el);
      await expect.poll(() => rows(el)).toHaveLength(3);
    },
  );

  it("sends the typed text once when Find is pressed", async () => {
    const { el, find } = await mount(async () => ({
      groupId: "invoice-group",
      taxId: "12345678Z",
      invoices: [],
    }));
    await type(el, "es 12345678z");
    await press(el);
    expect(find).toHaveBeenCalledExactlyOnceWith("es 12345678z");
  });

  it("says nothing names the number when no invoice matches, and offers no download", async () => {
    const { el } = await mount(async () => ({
      groupId: "invoice-group",
      taxId: "12345678Z",
      invoices: [],
    }));
    await type(el, "12345678Z");
    await press(el);
    await expect
      .poll(() =>
        el.shadowRoot!.querySelector("[data-test=none] [role=status]")?.textContent?.trim(),
      )
      .toBe(words["invoice_customer.none"]);
    expect(
      getComputedStyle(el.shadowRoot!.querySelector("[data-test=none] [role=status]")!).textAlign,
    ).toBe("center");
    expect(el.shadowRoot!.querySelector("[data-test=download]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
  });

  it("fits the search label and linked invoice rows on a phone", async () => {
    await page.viewport(390, 844);
    onTestFinished(async () => {
      await page.viewport(1280, 768);
    });
    const { el } = await mount(async () => THREE);
    el.canInspectInvoices = true;
    await searched(el);
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect
      .poll(() => table.shadowRoot!.querySelectorAll('[part="phone-row"]').length)
      .toBe(3);
    const label = taxField(el).shadowRoot!.querySelector(".field-label-text")!;
    const text = document.createRange();
    text.selectNodeContents(label);
    expect(text.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      taxField(el).getBoundingClientRect().right,
    );
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    const row = table.shadowRoot!.querySelector("tr[data-row-key]")!;
    expect(row.textContent).toContain(THREE.invoices[0]!.invoice);
    expect(row.textContent).toContain(formatMoney(THREE.invoices[0]!.total, currentLocale()));
    expect(row.textContent).toContain(THREE.invoices[0]!.name);
    expect(row.textContent).toContain(
      formatRecentDate(THREE.invoices[0]!.issuedAt, currentLocale()),
    );
    expect(row.querySelector("a.row-activate")).not.toBeNull();
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
      table.getBoundingClientRect().right,
    );
  });

  it("counts and lists three invoices in the answer's order and offers their data", async () => {
    vi.setSystemTime(new Date("2026-10-02T12:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mount(async () => THREE);
    await type(el, "12345678Z");
    await press(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=count]")?.textContent?.trim())
      .toBe(words["invoice_customer.count"].replace("{count}", "3").replace(" ", "\u00a0"));
    const days = locale === "en-GB" ? ["30 Sep", "2 Mar", "19 May"] : ["30 sep", "2 mar", "19 may"];
    expect(await rows(el)).toEqual(
      THREE.invoices.map((row, index) => [
        row.invoice,
        days[index],
        row.name,
        formatMoney(row.total, currentLocale()),
      ]),
    );
    const root = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const heading = root.querySelector<HTMLTableCellElement>('th[part="column-total"]')!;
    const row = root.querySelector<HTMLTableRowElement>("tr[data-row-key]")!;
    for (const element of [heading, row.cells[heading.cellIndex]!]) {
      const style = getComputedStyle(element);
      expect.soft(style.textAlign).toBe("end");
      expect.soft(style.fontVariantNumeric).toBe("tabular-nums");
    }
    const download = el.shadowRoot!.querySelector<WtButton>("[data-test=download]");
    expect(download?.textContent?.trim()).toBe(words["person.download_data"]);
    expect(download?.variant).toBe("secondary");
  });

  it("counts one invoice with the singular words", async () => {
    const { el } = await mount(async () => ({ ...THREE, invoices: THREE.invoices.slice(0, 1) }));
    await type(el, "12345678Z");
    await press(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=count]")?.textContent?.trim())
      .toBe(words["invoice_customer.count_one"].replace(" ", "\u00a0"));
  });

  it("clears the list and the download once the field is edited after a search", async () => {
    const { el } = await mount(async () => THREE);
    await type(el, "12345678Z");
    await press(el);
    await expect.poll(async () => (await rows(el)).length).toBe(3);
    await type(el, "12345678");
    expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=count]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=download]")).toBeNull();
  });

  it("drops an answer that arrives after the field was edited", async () => {
    let answer!: (value: InvoiceCustomerSearchDto) => void;
    const { el } = await mount(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await type(el, "12345678Z");
    await press(el);
    await type(el, "12345678");
    answer(THREE);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
  });

  it("shows the server's refusal of the document number under the field", async () => {
    const { el } = await mount(() =>
      Promise.reject({ code: "management.request_invalid", params: { field: "taxId" } }),
    );
    await type(el, "12345678Z");
    const button = findButton(el);
    await button.updateComplete;
    button.shadowRoot!.querySelector("button")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(button);
    await press(el);
    await expect
      .poll(() => taxField(el).error)
      .toBe(words["invoice_customer.document_number_invalid"]);
    const field = taxField(el);
    await expect
      .poll(() => field.shadowRoot!.activeElement)
      .toBe(field.shadowRoot!.querySelector("input"));
    expect(await bottomLine(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
  });

  it("downloads the selected group using the original search, and saves it under the server's name", async () => {
    const saving = spyOnSaving();
    const answer = pending<DownloadedFile>();
    const { el, find, download } = await mount(
      async () => THREE,
      () => answer.promise,
    );
    await searched(el);
    expect(preparing(el)).toBeNull();
    await pressDownload(el);
    expect(find).toHaveBeenCalledExactlyOnceWith("es 12345678z");
    expect(download).toHaveBeenCalledExactlyOnceWith("es 12345678z", "invoice-group");
    expect(downloadButton(el)!.disabled).toBe(true);
    expect(preparing(el)?.textContent?.trim()).toBe(words["invoice_customer.preparing"]);
    await pressDownload(el);
    expect(download).toHaveBeenCalledOnce();
    answer.resolve(FILE);
    await expect.poll(() => saving.links.length).toBe(1);
    expect(saving.links[0]!.download).toBe("invoice-customer-12345678Z.zip");
    expect(saving.links[0]!.href).toBe("blob:invoice-customer");
    expect(saving.blobs).toEqual([FILE.blob]);
    expect(saving.revoke).toHaveBeenCalledExactlyOnceWith("blob:invoice-customer");
    await el.updateComplete;
    expect(preparing(el)).toBeNull();
    expect(downloadButton(el)!.disabled).toBe(false);
    expect(refusal(el)).toBeNull();
  });

  it("saves under a fallback name when the server names no file", async () => {
    const saving = spyOnSaving();
    const { el } = await mount(
      async () => THREE,
      async () => ({ blob: FILE.blob, fileName: null }),
    );
    await searched(el);
    await pressDownload(el);
    await expect.poll(() => saving.links.length).toBe(1);
    expect(saving.links[0]!.download).toBe("invoice-customer-data.zip");
    expect(saving.revoke).toHaveBeenCalledOnce();
  });

  it("explains a lost permission and offers to sign in as an administrator, once, across the shadow root", async () => {
    spyOnSaving();
    const { el, download } = await mount(
      async () => THREE,
      () => Promise.reject({ code: "authorization.not_permitted" }),
    );
    const heard: Event[] = [];
    const listener = (event: Event) => heard.push(event);
    document.body.addEventListener("admin-sign-in", listener);
    try {
      await searched(el);
      await pressDownload(el);
      await expect.poll(() => refusalText(el)).toBe(words["invoice_customer.not_permitted"]);
      const signIn = refusal(el)!.querySelector<WtButton>("[data-test=admin-sign-in]")!;
      expect(signIn.textContent!.trim()).toBe(words["staff.sign_in_as_admin"]);
      expect(downloadButton(el)!.disabled).toBe(false);
      expect(findButton(el).disabled).toBe(false);
      signIn.click();
      expect(heard).toHaveLength(1);
      expect(heard[0]!.bubbles).toBe(true);
      expect(heard[0]!.composed).toBe(true);
      await pressDownload(el);
      expect(download).toHaveBeenCalledTimes(2);
    } finally {
      document.body.removeEventListener("admin-sign-in", listener);
    }
  });

  it("leaves space between a download's refusal sentence and the sign-in button", async () => {
    spyOnSaving();
    const { el } = await mount(
      async () => THREE,
      () => Promise.reject({ code: "authorization.not_permitted" }),
    );
    await searched(el);
    await pressDownload(el);
    await expect.poll(() => refusalText(el)).toBe(words["invoice_customer.not_permitted"]);
    expect(downloadButton(el)!.parentElement!.nextElementSibling).toBe(refusal(el));
    expect(refusalText(el)!.split(". ").at(-1)).toBe(
      words["staff.data_copy_not_permitted"].split(". ").at(-1),
    );
    const sentence = refusal(el)!
      .querySelector(".form-message[role=alert]")!
      .getBoundingClientRect();
    const button = refusal(el)!.querySelector("[data-test=admin-sign-in]")!.getBoundingClientRect();
    const across = Math.max(button.left - sentence.right, sentence.left - button.right);
    const down = button.top - sentence.bottom;
    expect(Math.max(across, down)).toBeGreaterThan(0);
  });

  it("puts Find's permission refusal in the bottom message and offers the administrator sign-in above it", async () => {
    const { el, find } = await mount(() => Promise.reject({ code: "authorization.not_permitted" }));
    const heard: Event[] = [];
    const listener = (event: Event) => heard.push(event);
    document.body.addEventListener("admin-sign-in", listener);
    try {
      await type(el, "12345678Z");
      await press(el);
      await expect.poll(() => bottomText(el)).toBe(words["invoice_customer.not_permitted"]);
      expect(refusal(el)).toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain(words["invoice_customer.not_permitted"]);
      const signIn = el.shadowRoot!.querySelector<WtButton>("[data-test=admin-sign-in]")!;
      expect(signIn.textContent!.trim()).toBe(words["staff.sign_in_as_admin"]);
      expect(signIn.closest("wt-form-actions")).toBeNull();
      expect(taxField(el).error).toBe("");
      expect(findButton(el).disabled).toBe(false);
      signIn.click();
      expect(heard).toHaveLength(1);
      expect(heard[0]!.bubbles).toBe(true);
      expect(heard[0]!.composed).toBe(true);
      await type(el, "01234567L");
      expect(await bottomLine(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=admin-sign-in]")).toBeNull();
      expect(find).toHaveBeenCalledOnce();
    } finally {
      document.body.removeEventListener("admin-sign-in", listener);
    }
  });

  it("keeps Find focusable while the first page loads", async () => {
    const answer = pending<InvoiceCustomerSearchDto>();
    const { el } = await mount(() => answer.promise);
    await type(el, "12345678Z");
    const find = findButton(el);
    find.shadowRoot!.querySelector("button")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(find);
    await press(el);
    await find.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(find.loading).toBe(true);
    taxField(el).focus();
    expect(el.shadowRoot!.activeElement).toBe(taxField(el));
    find.shadowRoot!.querySelector("button")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(find);
    answer.resolve(THREE);
    await expect.poll(async () => (await rows(el)).length).toBe(3);
  });

  it("keeps Find's refusal in the bottom message until Find is pressed again", async () => {
    const second = pending<InvoiceCustomerSearchDto>();
    let calls = 0;
    const { el } = await mount(() =>
      ++calls === 1 ? Promise.reject({ code: "server.internal" }) : second.promise,
    );
    await type(el, "12345678Z");
    await press(el);
    await expect.poll(() => bottomText(el)).toBe(codeMessage("server.internal"));
    expect(refusal(el)).toBeNull();
    await press(el);
    expect(await bottomLine(el)).toBeNull();
    second.resolve(THREE);
    await expect.poll(async () => (await rows(el)).length).toBe(3);
    expect(await bottomLine(el)).toBeNull();
  });

  it.each([
    ["invoice_customer.not_found", "invoice_customer.vanished"],
    ["node.read_only", "invoice_customer.read_only"],
  ] as const)("shows a download's %s refusal and keeps Download pressable", async (code, key) => {
    const saving = spyOnSaving();
    let refuse = true;
    const { el, download } = await mount(
      async () => THREE,
      async () => {
        if (refuse) throw { code };
        return FILE;
      },
    );
    await searched(el);
    await pressDownload(el);
    await expect.poll(() => refusalText(el)).toBe(words[key]);
    expect(refusal(el)!.querySelector("[data-test=admin-sign-in]")).toBeNull();
    expect(downloadButton(el)!.disabled).toBe(false);
    refuse = false;
    await pressDownload(el);
    expect(refusal(el)).toBeNull();
    await expect.poll(() => saving.links.length).toBe(1);
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("shows any other download refusal through the code's message", async () => {
    spyOnSaving();
    const { el } = await mount(
      async () => THREE,
      () => Promise.reject({ code: "server.internal" }),
    );
    await searched(el);
    await pressDownload(el);
    await expect.poll(() => refusalText(el)).toBe(codeMessage("server.internal"));
    expect(downloadButton(el)!.disabled).toBe(false);
  });

  it("shows Find's read-only refusal with the mirror's sentence and keeps Find pressable", async () => {
    const { el, find } = await mount(() => Promise.reject({ code: "node.read_only" }));
    await type(el, "12345678Z");
    await press(el);
    await expect.poll(() => bottomText(el)).toBe(words["invoice_customer.read_only"]);
    expect(refusal(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
    expect(findButton(el).variant).toBe("primary");
    await press(el);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("shows Find's other refusals through the code's message", async () => {
    const { el } = await mount(() => Promise.reject({ code: "server.internal" }));
    await type(el, "12345678Z");
    await press(el);
    await expect.poll(() => bottomText(el)).toBe(codeMessage("server.internal"));
    expect(refusal(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
  });

  it("drops a download's answer once the dialog has closed", async () => {
    const saving = spyOnSaving();
    const answer = pending<DownloadedFile>();
    const { el } = await mount(
      async () => THREE,
      () => answer.promise,
    );
    await searched(el);
    await pressDownload(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
    await expect.poll(() => el.open).toBe(false);
    answer.resolve(FILE);
    await tick();
    await el.updateComplete;
    expect(saving.links).toEqual([]);
    expect(saving.create).not.toHaveBeenCalled();
  });

  it("drops a download's answer once the field is edited", async () => {
    const saving = spyOnSaving();
    const answer = pending<DownloadedFile>();
    const { el } = await mount(
      async () => THREE,
      () => answer.promise,
    );
    await searched(el);
    await pressDownload(el);
    await type(el, "12345678");
    answer.resolve(FILE);
    await tick();
    await el.updateComplete;
    expect(saving.links).toEqual([]);
    expect(saving.create).not.toHaveBeenCalled();
  });

  it("drops a download's answer once a different number has been searched", async () => {
    const saving = spyOnSaving();
    const answer = pending<DownloadedFile>();
    const { el, find } = await mount(
      async () => THREE,
      () => answer.promise,
    );
    await searched(el);
    await pressDownload(el);
    await type(el, "87654321X");
    await press(el);
    expect(find).toHaveBeenLastCalledWith("87654321X");
    await expect.poll(() => downloadButton(el)).not.toBeNull();
    answer.resolve(FILE);
    await tick();
    await el.updateComplete;
    expect(saving.links).toEqual([]);
    expect(saving.create).not.toHaveBeenCalled();
    expect(preparing(el)).toBeNull();
    expect(downloadButton(el)!.disabled).toBe(false);
  });

  it("shows Find's not-found refusal through the code's message, not the download's fault sentence", async () => {
    const { el } = await mount(() => Promise.reject({ code: "invoice_customer.not_found" }));
    await type(el, "12345678Z");
    await press(el);
    await expect.poll(() => bottomText(el)).toBe(codeMessage("invoice_customer.not_found"));
    expect(await bottomText(el)).not.toBe(words["invoice_customer.vanished"]);
    expect(refusal(el)).toBeNull();
  });

  it("keeps Find quiet and disabled while a download is out, sends no search, and is primary again after", async () => {
    spyOnSaving();
    const answer = pending<DownloadedFile>();
    const { el, find } = await mount(
      async () => THREE,
      () => answer.promise,
    );
    await searched(el);
    expect(findButton(el).disabled).toBe(false);
    expect(findButton(el).variant).toBe("primary");
    await pressDownload(el);
    expect(findButton(el).disabled).toBe(true);
    expect(findButton(el).variant).toBe("secondary");
    await press(el);
    expect(find).toHaveBeenCalledOnce();
    expect(downloadButton(el)).not.toBeNull();
    expect(preparing(el)).not.toBeNull();
    answer.resolve(FILE);
    await expect.poll(() => findButton(el).variant).toBe("primary");
    expect(findButton(el).disabled).toBe(false);
  });

  it("forgets the first press when the dialog is closed and reopened", async () => {
    const { el } = await mount(async () => THREE);
    await type(el, "a b");
    await press(el);
    expect(taxField(el).error).toBe(words["invoice_customer.too_short"]);
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    expect(taxField(el).value).toBe("");
    await type(el, "a b");
    expect(taxField(el).error).toBe("");
    expect(await bottomLine(el)).toBeNull();
    expect(findButton(el).disabled).toBe(false);
  });
});

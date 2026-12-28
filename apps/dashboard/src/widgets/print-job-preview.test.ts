import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtModal } from "@waitron/ui/src/components/wt-modal.js";
import {
  cleanupWidgets,
  computedColour,
  expectNoA11yViolations,
  mountWidget,
} from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { PrintJobPreview } from "../api/printing-api.js";
import { PrintJobPreviewDialog } from "./print-job-preview.js";

const preview: PrintJobPreview = {
  widthDots: 512,
  columns: 42,
  text: "Coffee <img src=x onerror=alert(1)>\nTotal 12.50\n",
  qrData: ["javascript:alert(1)"],
  blocks: [
    { kind: "text", text: "Coffee <img src=x onerror=alert(1)>\nTotal 12.50\n" },
    { kind: "image", width: 8, height: 2, data: "gAE=", qrData: "javascript:alert(1)" },
    { kind: "feed", lines: 5 },
    { kind: "cut" },
  ],
  omittedGraphics: false,
  unsupported: false,
  truncated: false,
};

const initialViewport = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(initialViewport.width, initialViewport.height);
});

describe("print job preview", () => {
  it.each([
    ["en-GB", "Delivered ·", "4 h 50 min ago"],
    ["es-ES", "Entregado ·", "hace 4 h 50 min"],
  ])("labels the elapsed delivery time in %s", async (locale, label, expected) => {
    const previous = currentLocale();
    const deliveredAt = "2026-11-06T13:09:05.000Z";
    setLocale(locale);
    vi.setSystemTime(new Date("2026-11-06T18:00:00.000Z"));
    try {
      const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
        open: true,
        job: {
          id: "job",
          printerId: "printer",
          printerName: "Kitchen",
          status: "done",
          canResend: true,
          attempts: 3,
          lastError: "print_job.connection_refused",
          createdAt: "2026-11-06T13:00:00.000Z",
          deliveredAt,
          printout: { kind: "receipt", detail: "Table 3" },
          reprintRule: "own",
          reprintPrinterIds: [],
          stuck: false,
        } satisfies NonNullable<PrintJobPreviewDialog["job"]>,
      });
      expect(el.shadowRoot!.querySelector("[data-test=preview-reason]")).toBeNull();
      expect(
        el.shadowRoot!.querySelector("[data-test=preview-printout]")?.textContent?.trim(),
      ).toBe(locale === "en-GB" ? "Receipt · Table 3" : "Ticket · Table 3");
      const time = el.shadowRoot!.querySelector("[data-test=preview-time]")!;
      expect(time.textContent!.trim()).toBe(label);
      const relative = time.querySelector("wt-relative-time");
      await relative?.updateComplete;
      expect(relative?.shadowRoot?.querySelector("time")?.textContent).toBe(expected);
      expect(relative?.getAttribute("datetime")).toBe(deliveredAt);
    } finally {
      setLocale(previous);
      vi.useRealTimers();
    }
  });

  it.each([
    ["the same", "print_job.could_not_connect", ["Couldn't reach the printer"]],
    [
      "a different",
      "printer.not_visible",
      ["Couldn't reach the printer", "No print agent currently sees this printer."],
    ],
  ] as const)(
    "says each reason once when a failed receipt waits for %s reason",
    async (_case, waitReason, expected) => {
      const previous = currentLocale();
      setLocale("en-GB");
      try {
        const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
          open: true,
          job: {
            id: "job",
            printerId: "printer",
            printerName: "Kitchen",
            status: "failed",
            canResend: true,
            attempts: 1,
            lastError: "print_job.could_not_connect",
            waitReason,
            createdAt: "2026-11-06T13:00:00.000Z",
            deliveredAt: null,
            printout: { kind: "receipt", detail: "Table 3" },
            reprintRule: "own",
            reprintPrinterIds: [],
            stuck: true,
          } satisfies NonNullable<PrintJobPreviewDialog["job"]>,
        });
        const reasons = [...el.shadowRoot!.querySelectorAll("[data-test=preview-reason]")];
        expect(reasons.map((reason) => reason.textContent?.trim())).toEqual(expected);
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([
    ["light", 1280],
    ["dark", 1280],
    ["light", 390],
    ["dark", 390],
  ] as const)(
    "centres images and legend without shifting body text in %s at %i pixels",
    async (theme, width) => {
      await page.viewport(width, 800);
      const { el, host } = await mountWidget<PrintJobPreviewDialog>(
        "dashboard-print-job-preview",
        {
          open: true,
          preview: {
            ...preview,
            blocks: [
              { kind: "text", text: "Body".padEnd(42) + "\n", align: "center" },
              {
                kind: "image",
                width: 120,
                height: 120,
                data: btoa("\xff".repeat(1800)),
                align: "center",
              },
              { kind: "text", text: "VERI*FACTU\n", align: "center" },
              { kind: "image", width: 120, height: 1, data: btoa("\0".repeat(15)), align: "right" },
              { kind: "text", text: "Right", align: "right" },
            ],
          },
        },
        theme,
      );
      const paper = el.shadowRoot!.querySelector<HTMLElement>(".paper")!;
      const [body, legend, right] = paper.querySelectorAll("pre");
      const [image, rightImage] = paper.querySelectorAll("img");
      await image!.decode();
      const bounds = paper.getBoundingClientRect();
      const img = image!.getBoundingClientRect();
      expect(Math.abs((img.left + img.right) / 2 - (bounds.left + bounds.right) / 2)).toBeLessThan(
        1,
      );
      const textBounds = (element: Element) => {
        const range = document.createRange();
        const node = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;
        range.setStart(node, 0);
        range.setEnd(node, node.textContent!.trimEnd().length);
        return range.getBoundingClientRect();
      };
      const caption = textBounds(legend!);
      expect(
        Math.abs((caption.left + caption.right) / 2 - (img.left + img.right) / 2),
      ).toBeLessThan(1);
      expect(Math.abs(textBounds(body!).left - body!.getBoundingClientRect().left)).toBeLessThan(1);
      expect(getComputedStyle(right!).textAlign).toBe("right");
      expect(
        Math.abs(rightImage!.getBoundingClientRect().right - right!.getBoundingClientRect().right),
      ).toBeLessThan(1);
      await expectNoA11yViolations(host);
    },
  );
  it("shows both invoice pages at the receipt scale and lets a phone keyboard pan", async () => {
    await page.viewport(1440, 800);
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1273;
    const data = canvas.toDataURL().split(",")[1]!;
    const { el, host } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview,
    });
    const receiptWidth = el.shadowRoot!.querySelector(".paper")!.getBoundingClientRect().width;
    el.preview = {
      kind: "a4",
      pages: [
        { data, width: 900, height: 1273 },
        { data, width: 900, height: 1273 },
      ],
    };
    await el.updateComplete;
    const pages = [...el.shadowRoot!.querySelectorAll("img")];
    expect(pages.map((image) => image.alt)).toEqual([
      fill("printers.preview_invoice_page", { page: "1" }),
      fill("printers.preview_invoice_page", { page: "2" }),
    ]);
    const width = pages[0]!.getBoundingClientRect().width;
    expect(Math.abs(width / 210 - receiptWidth / 80)).toBeLessThan(0.015);
    expect(getComputedStyle(pages[0]!).outlineStyle).toBe("solid");
    await page.viewport(390, 800);
    for (const image of pages) {
      await image.decode();
      const drawn = image.getBoundingClientRect();
      expect(drawn.width).toBeCloseTo(width);
      expect(drawn.height / drawn.width).toBeCloseTo(1273 / 900);
    }
    const paper = el.shadowRoot!.querySelector<HTMLElement>(".paper-viewport")!;
    paper.focus();
    await userEvent.keyboard("{ArrowRight}");
    await vi.waitFor(() => expect(paper.scrollLeft).toBeGreaterThan(0));
    expect(el.shadowRoot!.textContent).not.toContain("These pages were redrawn");
    await expectNoA11yViolations(host);
  });

  it("keeps the labelled arrows and actions reachable on a phone", async () => {
    await page.viewport(390, 800);
    const { el, host } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview,
      previous: true,
      next: false,
      canReprint: true,
    });
    const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal")!;
    await modal.updateComplete;
    for (const key of ["previous", "next", "close", "reprint"]) {
      const control = el.shadowRoot!.querySelector<HTMLElement>(`[data-test=preview-${key}]`);
      expect(control, key).not.toBeNull();
      const bounds = control!.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(390);
      expect(bounds.bottom).toBeLessThanOrEqual(800);
    }
    const previous = el.shadowRoot!.querySelector("[data-test=preview-previous]")!;
    expect(previous.shadowRoot!.querySelector("button")).toHaveAccessibleName();
    await expectNoA11yViolations(host);
  });

  it("shows receipt text and QR content safely alongside a visual paper preview", async () => {
    const { el, host } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview,
    });
    expect(el.shadowRoot!.querySelector("pre")?.textContent).toBe(preview.text);
    expect(el.shadowRoot!.textContent).toContain(preview.qrData[0]);
    expect(el.shadowRoot!.querySelector("a,script")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("Approximate paper layout");
    const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal")!;
    await modal.updateComplete;
    expect(modal.heading).toBe(t("printers.preview_title"));
    expect(modal.querySelector('[slot="footer"]')?.textContent).toContain(t("action.close"));
    await expectNoA11yViolations(host);
  });

  it("closes with the fixed footer button and emits one preview-close event", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview,
    });
    const close = vi.fn();
    el.addEventListener("preview-close", close);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview-close]")!.click();
    await el.updateComplete;
    expect(el.open).toBe(false);
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });

  it("closes with Escape and tells the screen", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview,
    });
    const close = vi.fn();
    el.addEventListener("preview-close", close);
    await el.shadowRoot!.querySelector<WtModal>("wt-modal")!.updateComplete;
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(el.open).toBe(false));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it.each(["truncated", "unsupported"] as const)(
    "warns that a %s preview is incomplete",
    async (flag) => {
      const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
        open: true,
        preview: { ...preview, omittedGraphics: true, [flag]: true },
      });
      expect(el.shadowRoot!.textContent).toContain(t("printers.preview_graphics_omitted"));
      expect(el.shadowRoot!.textContent).toContain(t("printers.preview_incomplete"));
    },
  );

  it("explains a drawer-only job with no printable text", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview: { ...preview, text: "", qrData: [], blocks: [] },
    });
    expect(
      el
        .shadowRoot!.querySelector("[data-test=preview-empty] .empty-read-message")
        ?.textContent?.trim(),
    ).toBe(t("printers.preview_empty"));
    expect(el.shadowRoot!.querySelector("pre")).toBeNull();
  });

  it("draws grey shapes while the printout loads, and no words", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      loading: true,
    });
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-test=preview-loading] wt-placeholder"),
      ).not.toBeNull(),
    );
    const said = [...el.shadowRoot!.querySelectorAll("[role=status]")];
    expect(said.map((status) => status.textContent!.trim())).toEqual([""]);
    el.listCode = "connection.failed";
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector("[data-test=preview-error] + [data-test=preview-loading]"),
    ).not.toBeNull();
  });

  it("draws a failed printout read as the shared panel, and Try again calls the read", async () => {
    await page.viewport(1440, 1000);
    const retry = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      failure: { error: { code: "server.internal" } },
      retry,
    });
    const panel = el.shadowRoot!.querySelector(
      "[data-test=preview-error] [data-first-read-failed]",
    );
    expect(panel?.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      t("printers.preview_failed"),
    );
    const footer = el.shadowRoot!.querySelector("wt-form-actions")!;
    expect(footer.getBoundingClientRect().top - panel!.getBoundingClientRect().bottom).toBeLessThan(
      80,
    );
    panel!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("says the box cannot be reached", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      failure: { error: { code: "connection.failed" } },
    });
    expect(
      el.shadowRoot!.querySelector("[data-test=preview-error] [data-stage=unreachable]"),
    ).not.toBeNull();
  });

  it.each([
    ["the grey shapes", { loading: true }, ".read-list-shapes"],
    [
      "the failed panel",
      { failure: { error: { code: "server.internal" } }, retry: () => Promise.resolve() },
      "[data-first-read-failed]",
    ],
    [
      "the no-connection panel",
      { failure: { error: { code: "connection.failed" } }, retry: () => Promise.resolve() },
      "[data-stage=unreachable]",
    ],
  ])("starts %s as far under the job details as the printout", async (_state, state, drawn) => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      job: {
        id: "job",
        printerId: "printer",
        printerName: "Kitchen",
        status: "done",
        canResend: true,
        attempts: 1,
        lastError: null,
        createdAt: "2026-11-06T13:00:00.000Z",
        deliveredAt: "2026-11-06T13:09:05.000Z",
        printout: { kind: "receipt", detail: "Table 3" },
        reprintRule: "own",
        reprintPrinterIds: [],
        stuck: false,
      },
      preview,
    });
    const root = el.shadowRoot!;
    const under = (selector: string) =>
      root.querySelector(selector)!.getBoundingClientRect().top -
      root.querySelector(".summary")!.getBoundingClientRect().bottom;
    const printout = under(".paper-viewport");
    expect(printout).toBeGreaterThan(0);

    Object.assign(el, { preview: null, ...state });
    await vi.waitFor(() => expect(root.querySelector(drawn)).not.toBeNull());
    expect(under(drawn)).toBeCloseTo(printout, 0);
  });

  it("starts closed without a selected preview", async () => {
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {});
    expect(el.open).toBe(false);
    expect(el.shadowRoot!.querySelector<WtModal>("wt-modal")!.open).toBe(false);
  });
});

it("lets a keyboard user scroll a long stored receipt while Close remains visible", async () => {
  const { el, host } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
    open: true,
    preview: {
      ...preview,
      text: "Kitchen ticket line\n".repeat(100),
      blocks: [{ kind: "text", text: "Kitchen ticket line\n".repeat(100) }],
    },
  });
  const modal = el.shadowRoot!.querySelector<WtModal>("wt-modal")!;
  await modal.updateComplete;
  const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  await expectNoA11yViolations(host);
  body.focus();
  await userEvent.keyboard("{PageDown}");
  await vi.waitFor(() => expect(body.scrollTop).toBeGreaterThan(0));
  expect(
    el.shadowRoot!.querySelector("[data-test=preview-close]")!.getBoundingClientRect().bottom,
  ).toBeLessThan(window.innerHeight);
});

it.each(["light", "dark"] as const)(
  "renders ordered paper blocks and actual bitmap pixels in %s mode",
  async (theme) => {
    const { el, host } = await mountWidget<PrintJobPreviewDialog>(
      "dashboard-print-job-preview",
      { open: true, preview },
      theme,
    );
    const paper = el.shadowRoot!.querySelector<HTMLElement>(".paper")!;
    expect(paper).not.toBeNull();
    expect([...paper.children].map((node) => node.getAttribute("data-kind"))).toEqual([
      "text",
      "image",
      "feed",
      "cut",
    ]);
    expect(getComputedStyle(paper).backgroundColor).toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(paper).color).toBe("rgb(0, 0, 0)");
    const img = paper.querySelector("img")!;
    expect(img.src).toMatch(/^data:image\/png;base64,/);
    await img.decode();
    expect([img.naturalWidth, img.naturalHeight]).toEqual([8, 2]);
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 2;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    expect([...ctx.getImageData(0, 0, 2, 1).data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
    expect([...ctx.getImageData(7, 1, 1, 1).data]).toEqual([0, 0, 0, 255]);
    expect(
      paper.querySelector<HTMLElement>('[data-kind="feed"]')!.getBoundingClientRect().height,
    ).toBeGreaterThan(50);
    await expectNoA11yViolations(host);
  },
);

it("sizes the paper's text area to the job's columns and images in proportion to the job's line", async () => {
  const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
    open: true,
    preview: {
      ...preview,
      widthDots: 360,
      columns: 30,
      qrData: [],
      blocks: [
        { kind: "text", text: "x".repeat(30) },
        { kind: "text", text: "y".repeat(31) },
        // 180 dots = 15 printed columns at 12 dots per column: half the paper.
        { kind: "image", width: 180, height: 2, data: btoa("\0".repeat(23 * 2)) },
      ],
    },
  });
  await el.shadowRoot!.querySelector<WtModal>("wt-modal")!.updateComplete;
  const paper = el.shadowRoot!.querySelector<HTMLElement>(".paper")!;
  const [fits, spills] = [...paper.querySelectorAll("pre")];
  const lineHeight = parseFloat(getComputedStyle(fits!).lineHeight);
  expect(fits!.getBoundingClientRect().height).toBeLessThan(lineHeight * 1.5);
  expect(spills!.getBoundingClientRect().height).toBeGreaterThan(lineHeight * 1.5);
  const probe = document.createElement("span");
  probe.style.whiteSpace = "pre";
  probe.textContent = "0".repeat(30);
  paper.append(probe);
  const contentWidth = parseFloat(getComputedStyle(paper).width);
  expect(Math.abs(contentWidth - probe.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  probe.remove();
  const img = paper.querySelector("img")!;
  expect(Math.abs(img.getBoundingClientRect().width - contentWidth / 2)).toBeLessThanOrEqual(1);
  expect(el.shadowRoot!.querySelector("select")).toBeNull();
});

it.each([
  [42, 576],
  [30, 360],
])(
  "shows a %i-column, %i-dot job's bands across the whole paper, and narrower images in proportion",
  async (columns, widthDots) => {
    const band = (width: number) => ({
      kind: "image" as const,
      width,
      height: 28,
      data: btoa("\0".repeat((width / 8) * 28)),
    });
    const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
      open: true,
      preview: {
        ...preview,
        widthDots,
        columns,
        qrData: [],
        blocks: [band(widthDots), band(widthDots / 2), band(576)],
      },
    });
    await el.shadowRoot!.querySelector<WtModal>("wt-modal")!.updateComplete;
    const paper = el.shadowRoot!.querySelector<HTMLElement>(".paper")!;
    const [full, half, ruler] = [...paper.querySelectorAll("img")];
    await Promise.all([full!.decode(), half!.decode(), ruler!.decode()]);
    const contentWidth = parseFloat(getComputedStyle(paper).width);
    expect(Math.abs(full!.getBoundingClientRect().width - contentWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(half!.getBoundingClientRect().width - contentWidth / 2)).toBeLessThanOrEqual(1);
    // A band wider than the job's line (the width ruler) stays on the paper.
    expect(ruler!.getBoundingClientRect().width).toBeLessThanOrEqual(contentWidth + 1);
  },
);

it("draws consecutive images of one width as one picture, its alternative their lines of text", async () => {
  const { el, host } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
    open: true,
    preview: {
      ...preview,
      text: "Total 12.50\n\nFin\nAfter\nCentred\n",
      qrData: ["x"],
      blocks: [
        { kind: "image", width: 8, height: 2, data: "gAE=", text: "Total 12.50" },
        { kind: "image", width: 8, height: 2, data: "gAE=", text: "" },
        { kind: "image", width: 8, height: 2, data: "gAE=" },
        { kind: "image", width: 8, height: 1, data: "/w==", text: "Fin" },
        { kind: "image", width: 8, height: 2, data: "gAE=", qrData: "x" },
        { kind: "image", width: 8, height: 2, data: "gAE=", text: "After" },
        { kind: "image", width: 8, height: 2, data: "gAE=", text: "Centred", align: "center" },
        { kind: "image", width: 16, height: 1, data: "AAA=" },
      ],
    },
  });
  const images = [...el.shadowRoot!.querySelectorAll("img")];
  expect(images.map((img) => img.getAttribute("alt"))).toEqual([
    "Total 12.50\n\nFin",
    `${t("printers.preview_qr_data")}: x`,
    "After",
    "Centred",
    t("printers.preview_image"),
  ]);
  const merged = images[0]!;
  await merged.decode();
  expect([merged.naturalWidth, merged.naturalHeight]).toEqual([8, 7]);
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 7;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(merged, 0, 0);
  const dark = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[0] === 0;
  // Each band's own dots, one under another: dot 0 then dot 7 in each 8 × 2 band, a full row last.
  for (const top of [0, 2, 4]) {
    expect([dark(0, top), dark(7, top), dark(0, top + 1), dark(7, top + 1)]).toEqual([
      true,
      false,
      false,
      true,
    ]);
  }
  expect(Array.from({ length: 8 }, (_, x) => dark(x, 6))).toEqual(new Array(8).fill(true));
  await expectNoA11yViolations(host);
});

it("splits a long run of bands into pictures no taller than the bound, keeping the last band's dots", async () => {
  const bands = 1_250;
  const blank = btoa("\0".repeat(72 * 28));
  const lastBand = btoa("\0".repeat(72 * 27) + "\xff".repeat(72));
  const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
    open: true,
    preview: {
      ...preview,
      widthDots: 576,
      qrData: [],
      blocks: Array.from({ length: bands }, (_, index) => ({
        kind: "image" as const,
        width: 576,
        height: 28,
        data: index === bands - 1 ? lastBand : blank,
        text: `Line ${index}`,
      })),
    },
  });
  const images = [...el.shadowRoot!.querySelectorAll("img")];
  await Promise.all(images.map((img) => img.decode()));
  expect(images.length).toBeGreaterThan(1);
  for (const img of images) expect(img.naturalHeight).toBeLessThanOrEqual(8_192);
  expect(images.reduce((total, img) => total + img.naturalHeight, 0)).toBe(bands * 28);
  expect(images.at(-1)!.alt.split("\n").at(-1)).toBe(`Line ${bands - 1}`);
  const last = images.at(-1)!;
  const canvas = document.createElement("canvas");
  canvas.width = last.naturalWidth;
  canvas.height = last.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(last, 0, 0);
  const bottom = last.naturalHeight - 1;
  expect([...ctx.getImageData(0, bottom, 1, 1).data]).toEqual([0, 0, 0, 255]);
  expect([...ctx.getImageData(575, bottom, 1, 1).data]).toEqual([0, 0, 0, 255]);
  expect([...ctx.getImageData(0, bottom - 1, 1, 1).data]).toEqual([255, 255, 255, 255]);
});

it.each([
  ["done", "var(--wt-color-success)"],
  ["failed", "var(--wt-color-danger)"],
  ["unknown", "var(--wt-color-warning)"],
  ["printing", "var(--wt-color-primary)"],
  ["queued", "var(--wt-color-text-muted)"],
] as const)("paints a %s job's status dot from %s", async (status, token) => {
  const { el } = await mountWidget<PrintJobPreviewDialog>("dashboard-print-job-preview", {
    open: true,
    job: {
      id: "job",
      printerId: "printer",
      printerName: "Kitchen",
      status,
      canResend: true,
      attempts: 1,
      lastError: null,
      createdAt: "2026-11-06T13:00:00.000Z",
      deliveredAt: null,
      printout: { kind: "receipt", detail: "Table 3" },
      reprintRule: "own",
      reprintPrinterIds: [],
      stuck: false,
    } satisfies NonNullable<PrintJobPreviewDialog["job"]>,
  });
  const root = el.shadowRoot!;
  const dot = root.querySelector<HTMLElement>("[data-test=preview-status] dashboard-status-dot")!;
  expect(dot.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(dot).backgroundColor).toBe(computedColour(root, token));
});

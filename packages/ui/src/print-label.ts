import { divertToPhone } from "./phone-action.js";
import { ownSize } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { applyTokens } from "./tokens/index.js";

export interface EquipmentLabelContent {
  qr: string;
  code: string;
  name: string;
  /** A line under the code; a label with one prints its name above the QR. */
  note?: string;
}

function appendLabel(doc: Document, container: HTMLElement, label: EquipmentLabelContent) {
  const image = doc.createElement("img");
  image.src = label.qr;
  image.alt = "";
  const code = doc.createElement("p");
  code.textContent = label.code;
  const name = doc.createElement("p");
  name.textContent = label.name;
  if (label.note === undefined) container.append(image, name, code);
  else {
    const note = doc.createElement("p");
    note.textContent = label.note;
    container.append(name, image, code, note);
  }
  return image;
}

export function printEquipmentLabel(
  label: EquipmentLabelContent | EquipmentLabelContent[],
  printFrame: (view: Window) => void = (view) => view.print(),
): void {
  if (divertToPhone()) return;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  applyTokens(frame);
  frame.style.position = "fixed";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.addEventListener("load", () => {
    const view = frame.contentWindow!;
    const doc = frame.contentDocument!;
    for (const token of [
      "--wt-font-family",
      "--wt-font-size-md",
      "--wt-font-size-xl",
      "--wt-font-weight-bold",
    ])
      doc.documentElement.style.setProperty(
        token,
        token.startsWith("--wt-font-size-")
          ? `${ownSize(token.slice("--wt-font-size-".length) as "md" | "xl", WAITRON_DEFAULTS)}px`
          : WAITRON_DEFAULTS.structure[token]!,
      );
    doc.documentElement.style.setProperty(
      "--wt-color-field-line",
      WAITRON_DEFAULTS.light["--wt-color-field-line"]!,
    );
    const style = doc.createElement("style");
    style.textContent =
      "body{margin:0;font-family:var(--wt-font-family);font-size:var(--wt-font-size-md);text-align:center}" +
      "img{width:40mm;height:40mm}p{margin:2mm 0;overflow-wrap:anywhere}p:first-of-type{font-size:var(--wt-font-size-xl);font-weight:var(--wt-font-weight-bold)}" +
      "section p:nth-of-type(2):not(:last-child){font-size:calc(2 * var(--wt-font-size-xl));font-weight:var(--wt-font-weight-bold)}";
    // The line sits inside the edge: outside, Chromium leaves a stray one at the foot of a page.
    if (Array.isArray(label))
      style.textContent +=
        "@page{size:A4}body{display:grid;grid-template-columns:48% 48%;justify-content:center}" +
        "section{box-sizing:border-box;padding:4mm;break-inside:avoid;outline:1px solid var(--wt-color-field-line);outline-offset:-1px}";
    doc.head.append(style);
    const images = Array.isArray(label)
      ? label.map((item) => {
          const card = doc.createElement("section");
          doc.body.append(card);
          return appendLabel(doc, card, item);
        })
      : [appendLabel(doc, doc.body, label)];
    view.addEventListener("afterprint", () => frame.remove(), { once: true });
    Promise.all(images.map((image) => image.decode())).then(
      () => printFrame(view),
      () => frame.remove(),
    );
  });
  frame.srcdoc = "<!doctype html><title>Waitron</title>";
  document.body.append(frame);
}

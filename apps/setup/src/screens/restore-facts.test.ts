import { type CSSResult, type TemplateResult, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { countryNameFor } from "@waitron/country-packs";
import { formatZoneName } from "@waitron/shared";
import type { WtDisclosure } from "@waitron/ui/src/components/wt-disclosure.js";
import type { RecoveryBackupPreview } from "../api/client.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { restoreFacts, restoreFactsStyles, restoreMore } from "./restore-facts.js";

const SOURCE_ID = "a1b2c3d4".repeat(8);
const CREATED = new Date(2026, 11, 10, 7, 51).toISOString();
const REFUSED = new Date(2026, 11, 11, 9, 5).toISOString();
const LAST_WRITE = new Date(2026, 11, 12, 20, 14).toISOString();

const preview = (overrides: Partial<RecoveryBackupPreview> = {}): RecoveryBackupPreview => ({
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "ES-common",
    timeZone: "Europe/Madrid",
  },
  activationSourceId: SOURCE_ID,
  sourceId: SOURCE_ID,
  createdAt: CREATED,
  environment: "production",
  nodeId: "b00a1fa4-5e6f-4a1b-9c2d-0123456789ab",
  nodeRecoveryKeyName: "2026-11-20 · AZKV",
  taxpayer: { legalName: "Delgado Dining SL", taxId: "B12345678" },
  venueName: "Casa Delgado",
  ...overrides,
});

let host: HTMLElement | undefined;
afterEach(() => {
  setLocale("en-GB");
  host?.remove();
  host = undefined;
});

function mount(template: TemplateResult): ShadowRoot {
  host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const styles = [restoreFactsStyles].flat(Infinity as 1) as CSSResult[];
  root.adoptedStyleSheets = styles.map((style) => style.styleSheet!);
  render(template, root);
  return root;
}

function row(root: ParentNode, label: string): HTMLElement {
  const term = [...root.querySelectorAll("dt")].find((dt) => dt.textContent?.trim() === label);
  expect(term, `a row labelled ${label}`).toBeDefined();
  return term!.nextElementSibling as HTMLElement;
}

const KEEP =
  "The tax agency may not have those sales either. Keep the paper receipts and the cash in the drawer.";
const lossAfter = (iso: string) =>
  `Sales and changes made after ${localTime(iso, "absolute")} are not in this backup.`;

const text = (node: Node) => node.textContent?.replace(/\s+/g, " ").trim() ?? "";
const lines = (element: HTMLElement) =>
  element.innerText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

it("shows the backup's date in the page's format, not as ISO", () => {
  const root = mount(restoreFacts(preview(), { lossLine: false }));
  const made = row(root, t("restore.preview_date"));
  expect(text(made)).toBe(localTime(CREATED, "absolute"));
  expect(made.querySelector("time")?.dateTime).toBe(CREATED);
  expect(text(root)).not.toContain(CREATED);
  expect(text(root)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
});

it("a backup location's date is when it was last written", () => {
  const written = new Date(2026, 11, 11, 7, 51).toISOString();
  const root = mount(restoreFacts(preview({ locationWrittenAt: written }), { lossLine: false }));
  const made = text(row(root, t("restore.preview_date")));
  expect(made).toBe(localTime(written, "absolute"));
  expect(made).not.toBe(localTime(CREATED, "absolute"));
});

it("an empty last-written date shows when the backup was made", () => {
  const root = mount(restoreFacts(preview({ locationWrittenAt: "" }), { lossLine: false }));
  const made = row(root, t("restore.preview_date"));
  expect(text(made)).toBe(localTime(CREATED, "absolute"));
  expect(made.querySelector("time")?.dateTime).toBe(CREATED);
});

it.each([
  ["its last write", LAST_WRITE, REFUSED, LAST_WRITE],
  ["the time the box gave on refusing", undefined, REFUSED, REFUSED],
  ["the time the box gave on refusing, for an empty last write", "", REFUSED, REFUSED],
])("a location's date is %s, and later sales are not in it", (_, written, refused, shown) => {
  const root = mount(
    restoreFacts(preview({ locationWrittenAt: written }), {
      lossLine: true,
      location: { lastWriteAt: refused },
    }),
  );
  expect(lines(row(root, t("restore.preview_date")))).toEqual([
    localTime(shown, "absolute"),
    lossAfter(shown),
    KEEP,
  ]);
});

it.each([
  ["en-GB", "Unknown"],
  ["es-ES", "Desconocida"],
  ["ca-ES", "Desconeguda"],
])("a location's date nobody knows says so in %s, with a warning", (locale, word) => {
  setLocale(locale);
  const root = mount(restoreFacts(preview(), { lossLine: true, location: {} }));
  expect(lines(row(root, t("restore.preview_date")))).toEqual([
    word,
    locale === "en-GB"
      ? "Recent sales and changes may be missing."
      : t("restore.facts.may_be_missing"),
    locale === "en-GB" ? KEEP : t("restore.facts.keep"),
  ]);
});

it("says later sales are not in the backup only where asked", () => {
  const asked = mount(restoreFacts(preview(), { lossLine: true }));
  expect(lines(row(asked, t("restore.preview_date")))).toEqual([
    "10 Dec 2026 07:51",
    "Sales and changes made after 10 Dec 2026 07:51 are not in this backup.",
    KEEP,
  ]);
  const named = asked.querySelector<HTMLTimeElement>(".loss time")!;
  expect(named.dateTime).toBe(CREATED);
  expect(getComputedStyle(named).whiteSpace).toBe("nowrap");
  host!.remove();
  const notAsked = mount(restoreFacts(preview(), { lossLine: false }));
  expect(text(notAsked)).not.toContain("not in this backup");
  expect(notAsked.querySelector(".loss")).toBeNull();
});

it.each([
  ["a dated copy", {}, lossAfter(CREATED)],
  [
    "a location's copy nobody can date",
    { location: {} },
    "Recent sales and changes may be missing.",
  ],
])(
  "%s says in bold what will be missing and, for a live venue only, what to keep",
  (_, options, loss) => {
    const live = mount(restoreFacts(preview(), { lossLine: true, ...options }));
    const said = [...live.querySelectorAll<HTMLElement>(".loss")];
    expect(said.map(text)).toEqual([loss, KEEP]);
    const [bold, normal] = said.map((line) => getComputedStyle(line).fontWeight);
    expect(Number(bold)).toBeGreaterThan(Number(normal));
    host!.remove();
    const practice = mount(
      restoreFacts(preview({ environment: "preproduction" }), { lossLine: true, ...options }),
    );
    expect([...practice.querySelectorAll(".loss")].map(text)).toEqual([loss]);
    host!.remove();
    const notAsked = mount(restoreFacts(preview(), { lossLine: false, ...options }));
    expect(notAsked.querySelector(".loss")).toBeNull();
  },
);

it.each([
  ["not a date", "not a date"],
  ["", "—"],
])("a backup date %j that cannot be read is shown as %j, with no loss line", (stored, shown) => {
  const root = mount(restoreFacts(preview({ createdAt: stored }), { lossLine: true }));
  const made = row(root, t("restore.preview_date"));
  expect(lines(made)).toEqual([shown]);
  expect(made.querySelector("time")).toBeNull();
  expect(text(root)).not.toContain("not in this backup");
  expect(root.querySelector(".loss")).toBeNull();
});

it("names the venue in bold and the business with its tax number", () => {
  const root = mount(restoreFacts(preview(), { lossLine: false }));
  const venue = row(root, t("restore.preview_venue"));
  expect(text(venue)).toBe("Casa Delgado");
  expect(Number(getComputedStyle(venue.firstElementChild!).fontWeight)).toBeGreaterThanOrEqual(600);
  expect(text(row(root, t("restore.preview_business")))).toBe("Delgado Dining SL (B12345678)");
});

it("a preproduction backup reads Preparation or demo", () => {
  const root = mount(restoreFacts(preview({ environment: "preproduction" }), { lossLine: false }));
  const mode = row(root, "Mode").querySelector<HTMLElement & { tone?: string }>(
    "[data-test=mode]",
  )!;
  expect(text(mode)).toBe("Preparation or demo");
  expect(mode.tone).toBe("neutral");
});

it("a production backup reads Live", () => {
  const root = mount(restoreFacts(preview(), { lossLine: false }));
  const mode = row(root, "Mode").querySelector<HTMLElement & { tone?: string }>(
    "[data-test=mode]",
  )!;
  expect(text(mode)).toBe(t("mode_pill.live"));
  expect(mode.tone).toBe("success");
});

it("keeps the 64-character backup id off the page", () => {
  const evidence = document.createElement("p");
  evidence.textContent = "evidence";
  const facts = mount(restoreFacts(preview(), { lossLine: true }));
  const factsText = text(facts);
  host!.remove();
  const more = mount(restoreMore(preview(), evidence));
  for (const shown of [factsText, text(more)]) {
    expect(shown).not.toContain(SOURCE_ID);
    expect(shown).not.toContain(SOURCE_ID.slice(0, 8));
  }
});

it("More about this backup holds the key name, country, zone and box", async () => {
  const evidence = document.createElement("p");
  evidence.textContent = "The evidence";
  const root = mount(restoreMore(preview(), evidence));
  const disclosure = root.querySelector<WtDisclosure>("wt-disclosure")!;
  expect(disclosure.open).toBe(false);
  disclosure.open = true;
  await disclosure.updateComplete;
  expect(disclosure.getAttribute("heading")).toBe("More about this backup");
  const key = row(disclosure, t("restore.preview_node_key"));
  expect(lines(key)).toEqual([
    "2026-11-20 · AZKV",
    "The restored venue uses this master key. Keep it with its recovery pack.",
  ]);
  expect(text(row(disclosure, "Country"))).toBe("Spain");
  expect(text(row(disclosure, "Time zone"))).toBe("Central European Time");
  expect(text(row(disclosure, t("restore.preview_node")))).toBe("B00A 1FA4");
  expect(disclosure.lastElementChild).toBe(evidence);
  expect([...disclosure.querySelectorAll("dt")].map(text)).toEqual([
    t("restore.preview_node_key"),
    "Country",
    "Time zone",
    t("restore.preview_node"),
  ]);
});

it.each([null, ""])(
  "leaves out the master key row and its note when the key name is %j",
  async (name) => {
    const root = mount(restoreMore(preview({ nodeRecoveryKeyName: name }), null));
    const disclosure = root.querySelector<WtDisclosure>("wt-disclosure")!;
    disclosure.open = true;
    await disclosure.updateComplete;
    expect([...disclosure.querySelectorAll("dt")].map(text)).toEqual([
      "Country",
      "Time zone",
      t("restore.preview_node"),
    ]);
    expect(text(disclosure)).not.toContain(t("restore.facts.key_note"));
  },
);

it("shows a dash when the backup's time zone is unreadable", () => {
  const backup = preview({
    fiscalSelection: { ...preview().fiscalSelection!, timeZone: "Unknown/Place" },
  });
  expect(text(row(mount(restoreMore(backup, null)), "Time zone"))).toBe("—");
});

it("leaves out country and time zone when the backup names no fiscal selection", () => {
  const root = mount(restoreMore(preview({ fiscalSelection: undefined }), null));
  const disclosure = root.querySelector("wt-disclosure")!;
  expect([...disclosure.querySelectorAll("dt")].map(text)).toEqual([
    t("restore.preview_node_key"),
    t("restore.preview_node"),
  ]);
  expect(disclosure.lastElementChild?.localName).toBe("dl");
});

/** The Spanish catalogue's words for `key`, which must differ from the English. */
function spanish(key: StringKey): string {
  const words = t(key, "es-ES");
  expect(words, key).not.toBe(t(key, "en-GB"));
  return words;
}

it("Spanish", () => {
  setLocale("es-ES");
  const facts = mount(restoreFacts(preview(), { lossLine: true }));
  expect(lines(row(facts, spanish("restore.preview_date")))).toEqual([
    localTime(CREATED, "absolute"),
    spanish("restore.facts.missing").replace("{time}", localTime(CREATED, "absolute")!),
    spanish("restore.facts.keep"),
  ]);
  expect(text(row(facts, t("restore.preview_business")))).toBe("Delgado Dining SL (B12345678)");
  expect(row(facts, spanish("restore.facts.mode"))).toBeDefined();
  host!.remove();
  const more = mount(restoreMore(preview({ environment: "preproduction" }), null));
  const disclosure = more.querySelector("wt-disclosure")!;
  expect(disclosure.getAttribute("heading")).toBe(spanish("restore.facts.more"));
  const country = text(row(disclosure, spanish("restore.facts.country")));
  expect(country).toBe(countryNameFor("ES", "es-ES"));
  expect(country).not.toBe(countryNameFor("ES", "en-GB"));
  expect(text(row(disclosure, spanish("restore.facts.time_zone")))).toBe(
    formatZoneName(Date.now(), "es-ES", "Europe/Madrid", "longGeneric"),
  );
  expect(text(row(disclosure, t("restore.preview_node")))).toBe("B00A 1FA4");
  expect(text(row(disclosure, spanish("restore.preview_node_key")))).toContain(
    spanish("restore.facts.key_note"),
  );
});

it("Spanish names a preproduction backup in the mode badge's Spanish words", () => {
  setLocale("es-ES");
  const root = mount(restoreFacts(preview({ environment: "preproduction" }), { lossLine: false }));
  expect(text(row(root, spanish("restore.facts.mode")))).toBe(spanish("mode_pill.not_live"));
});

it("names its rows Venue, Business, Backup made and Mode, and the box Box; in Spanish their Spanish words", () => {
  const rows = (root: ParentNode) => [...root.querySelectorAll("dt")].map(text);
  expect(rows(mount(restoreFacts(preview(), { lossLine: false })))).toEqual([
    "Venue",
    "Business",
    "Backup made",
    "Mode",
  ]);
  host!.remove();
  expect(rows(mount(restoreMore(preview(), null)))).toContain("Box");
  host!.remove();
  setLocale("es-ES");
  expect(rows(mount(restoreFacts(preview(), { lossLine: false })))).toEqual([
    "Local",
    spanish("restore.preview_business"),
    spanish("restore.preview_date"),
    "Modo",
  ]);
  host!.remove();
  expect(rows(mount(restoreMore(preview(), null)))).toContain("Servidor");
});

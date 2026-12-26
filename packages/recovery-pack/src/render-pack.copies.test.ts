import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { RecoveryPackFile } from "./pack-file.js";
import { PACK_WORDS, type PackCoverLocale } from "./i18n/pack-words.js";
import { readRecoveryPackPdf } from "./read-pack-pdf.js";
import {
  renderPlacedRecoveryPack,
  renderRecoveryPack,
  type CopyLocation,
  type PackCopies,
  type RenderPackInput,
} from "./render-pack.js";

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../apps/server/src/assets/${name}`, import.meta.url)));
const fonts = {
  regular: font("invoice-noto-sans.ttf"),
  mono: font("invoice-noto-sans-mono.ttf"),
};

const KEY_SIZE = 14;
const masterKey = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";
const file: RecoveryPackFile = {
  kind: "waitron-recovery-pack",
  version: 2,
  number: 2,
  madeAt: "2026-12-22T23:30:00.000Z",
  bucketCode: null,
  masterKey,
  masterKeyName: "2026-12-23 · QZJV",
  masterKeyHeldBy: null,
};
const LOCALES = Object.keys(PACK_WORDS) as PackCoverLocale[];

const own: CopyLocation = {
  address: "https://s3.eu-south-2.example.com",
  bucket: "casa-delgado-copias",
  region: "eu-south-2",
};
const long: CopyLocation = {
  address: "https://4f9a1c7be2d8406395bb0e6fd2a7c813.eu.r2.cloudflarestorage.com",
  bucket: "casa-delgado-copias",
  region: "auto",
};

function input(
  copies?: RenderPackInput["copies"],
  overrides: Partial<RenderPackInput> = {},
): RenderPackInput {
  return {
    locale: "en",
    timeZone: "Europe/Madrid",
    loadFonts: async () => fonts,
    pack: { venueName: "Casa Delgado", madeAt: file.madeAt, number: 2 },
    parts: [],
    file,
    copies,
    ...overrides,
  };
}

type Item = { str: string; size: number; mono: boolean; y: number };

async function page1(bytes: Uint8Array) {
  const loading = getDocument({
    data: Uint8Array.from(bytes),
    useSystemFonts: false,
    fontExtraProperties: true,
  });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    await page.getOperatorList();
    const items = (await page.getTextContent()).items.flatMap((item): Item[] =>
      "str" in item && item.str.trim() !== ""
        ? [
            {
              str: item.str,
              size: item.transform[3],
              mono: page.commonObjs.get(item.fontName).name.includes("NotoSansMono"),
              y: item.transform[5],
            },
          ]
        : [],
    );
    const text = items
      .map((item) => item.str)
      .join(" ")
      .replace(/\s+/g, " ");
    /** The equal-width text below the key, one string per printed line. */
    const lines = new Map<number, string>();
    for (const { mono, size, str, y } of items)
      if (mono && size < KEY_SIZE) lines.set(y, (lines.get(y) ?? "") + str);
    return {
      pages: pdf.numPages,
      items,
      text,
      typed: [...lines.values()],
      smallest: Math.min(...items.map((item) => item.size)),
    };
  } finally {
    await loading.destroy();
  }
}

const squash = (text: string) => text.replace(/\s+/g, "");

/** The page from the places' heading on. */
async function placesOf(copies: RenderPackInput["copies"], overrides?: Partial<RenderPackInput>) {
  const { pdf, placesPrinted } = await renderPlacedRecoveryPack(input(copies, overrides));
  const page = await page1(pdf);
  expect(page.pages).toBe(1);
  return { ...page, placesPrinted, places: page.text.slice(page.text.indexOf("Where your")) };
}

const HEADING = "Where your copies were on 23 Dec 2026";
const CONTINUOUS =
  "Continuous copy Choose Restore from my backup location. You also need the access keys from your storage provider.";
const SCHEDULED =
  "Scheduled backups, off-box storage Choose Restore from my backup location. You also need the access keys from your storage provider.";
const CLOUD =
  "Scheduled backups, Waitron Cloud Choose Restore from backup, then Restore from Waitron Cloud. You need to sign in to Waitron Cloud.";
const FOLDER =
  "Scheduled backups, box's folder The copies in the box's own folder are lost with it.";
const NONE =
  "No copies were set up when this pack was made. Once they are, print a new pack from Backups.";

describe("where the copies were", () => {
  it.each<[string, RenderPackInput["copies"], boolean, string]>([
    [
      "the continuous copy",
      { continuous: { ...own, folder: "local-1" } },
      true,
      `${CONTINUOUS} Storage address: https://s3.eu-south-2.example.com Bucket name: casa-delgado-copias Region: eu-south-2 Folder: local-1`,
    ],
    [
      "scheduled backups in the owner's storage",
      { scheduled: { ...own, folder: "programadas" } },
      true,
      `${SCHEDULED} Storage address: https://s3.eu-south-2.example.com Bucket name: casa-delgado-copias Region: eu-south-2 Folder: programadas`,
    ],
    ["scheduled backups in Waitron Cloud", { cloud: true }, true, CLOUD],
    [
      "only the box's own folder",
      { boxFolder: true },
      true,
      `There is no copy away from the box. ${FOLDER}`,
    ],
    [
      "all four, the continuous copy first whatever order they are given in",
      {
        boxFolder: true,
        cloud: true,
        scheduled: { bucket: "second" },
        continuous: { bucket: "first" },
      },
      true,
      `${CONTINUOUS} Storage: Amazon S3 Bucket name: first ${SCHEDULED} Storage: Amazon S3 Bucket name: second ${CLOUD} ${FOLDER}`,
    ],
    [
      "settings saved as empty text, which are unset",
      { continuous: { address: "", bucket: "first", region: "", folder: "" } },
      true,
      `${CONTINUOUS} Storage: Amazon S3 Bucket name: first`,
    ],
    ["no copies given", undefined, false, NONE],
    ["no copies set up", {}, false, NONE],
    [
      "settings that could not be read",
      "unreadable",
      false,
      "The places could not be read when this pack was made.",
    ],
  ])("says so for %s", async (_name, copies, printed, expected) => {
    const { places, placesPrinted } = await placesOf(copies);
    expect(places).toBe(`${HEADING} ${expected}`);
    expect(placesPrinted).toBe(printed);
  });

  it("offers the Cloud code only on a pack that has it", async () => {
    const start = "To start in Waitron Cloud, scan the code above on the right.";
    const cloudAddress = "https://casa-delgado.waitron.app/";
    expect((await placesOf(undefined, { cloudAddress })).text).toContain(start);
    expect((await placesOf(undefined)).text).not.toContain(start);
  });

  it("draws the values, and only the values, in the equal-width face", async () => {
    const { typed } = await placesOf({ continuous: { ...own, folder: "local-1" } });
    expect(typed).toEqual([own.address, own.bucket, own.region, "local-1"]);
  });

  it("returns the same pack from renderRecoveryPack", async () => {
    const page = await page1(await renderRecoveryPack(input({ cloud: true })));
    expect(page.text).toContain(CLOUD);
  });

  it("never carries an access key or password that comes with a location", async () => {
    const secrets = { accessKeyId: "AKIAEXAMPLEID", secretAccessKey: "wJalrEXAMPLESECRET" };
    // @ts-expect-error -- a location has no place for a key
    const typed: CopyLocation = { bucket: "first", accessKeyId: "AKIAEXAMPLEID" };
    const copies: PackCopies = {
      continuous: { ...typed, ...secrets },
      scheduled: { ...own, ...secrets },
    };
    const { pdf } = await renderPlacedRecoveryPack(input(copies));
    const said = (await page1(pdf)).text + JSON.stringify(await readRecoveryPackPdf(pdf));
    expect(said).toContain("casa-delgado-copias");
    for (const secret of Object.values(secrets)) expect(said).not.toContain(secret);
  });
});

describe("places that are long", () => {
  const cloudAddress = "https://casa-delgado.waitron.app/";
  const folder =
    "restaurants/delgado-and-sons/valencia-region/valencia/casa-delgado-town-hall-square/waitron/backups/main-box/scheduled/keep-seven-years/since-december-2026";
  const four = (streamFolder: string, scheduledFolder: string): PackCopies => ({
    continuous: { ...long, folder: streamFolder },
    scheduled: { ...long, folder: scheduledFolder },
    cloud: true,
    boxFolder: true,
  });

  it.each(LOCALES)("prints realistic lengths whole, at 8 points or more (%s)", async (locale) => {
    const page = await placesOf(four("local-1", folder), { locale, cloudAddress });
    expect(page.placesPrinted).toBe(true);
    expect(page.smallest).toBeGreaterThanOrEqual(7.99);
    const values = page.typed.join("");
    expect(values).toBe(
      [
        long.address,
        long.bucket,
        long.region,
        "local-1",
        long.address,
        long.bucket,
        long.region,
        folder,
      ].join(""),
    );
    const { continuous, scheduled, cloud, boxFolder } = PACK_WORDS[locale].recovery;
    expect(scheduled.say).toBe(continuous.say);
    for (const { label, say } of [continuous, scheduled, cloud, boxFolder]) {
      expect(squash(page.text)).toContain(squash(label));
      expect(squash(page.text)).toContain(squash(say));
    }
  });

  it.each(LOCALES)(
    "keeps the key and steps, and says the places are too long, when they do not fit (%s)",
    async (locale) => {
      const venueName = "Ԫ".repeat(256);
      const huge = "restaurant-folder/".repeat(57).slice(0, 1024);
      expect(huge).toHaveLength(1024);
      const words = PACK_WORDS[locale].recovery;
      const page = await placesOf(four(huge, huge), {
        locale,
        cloudAddress: `https://${"venue-name.".repeat(22)}example.com/`,
        pack: { ...input().pack, venueName },
      });
      expect(page.placesPrinted).toBe(false);
      expect(page.smallest).toBeGreaterThanOrEqual(7.99);
      expect(squash(page.text)).toContain(venueName);
      expect(page.text).not.toContain("…");
      expect(page.typed).toEqual([]);
      expect(page.text).toContain(masterKey);
      for (const step of words.steps) expect(squash(page.text)).toContain(squash(step));
      expect(squash(page.text).endsWith(squash(words.tooLong))).toBe(true);
    },
  );

  it("prints one very long folder whole when it fits", async () => {
    const huge = "restaurant-folder/".repeat(57).slice(0, 1024);
    const page = await placesOf({ continuous: { ...long, folder: huge } });
    expect(page.placesPrinted).toBe(true);
    expect(page.typed.join("")).toContain(huge);
    expect(page.smallest).toBeGreaterThanOrEqual(7.99);
  });

  it.each([
    ["just after a hyphen", "-", 1],
    ["on either side of a space", " ", 0],
  ] as const)("never breaks a value %s", async (_name, mark, kept) => {
    // Between them these lengths put the mark at the end of each field's first line.
    for (let lead = 44; lead < 51; lead++) {
      const at = (length: number): CopyLocation => {
        const value = "x".repeat(length) + mark + "y".repeat(60);
        return { address: "https://s3.example", bucket: value, region: value, folder: value };
      };
      const { typed } = await placesOf({ continuous: at(lead), scheduled: at(lead + 7) });
      const lines = typed.map(squash).filter((line) => /^[xy-]+$/.test(line));
      for (const length of [lead, lead, lead, lead + 7, lead + 7, lead + 7]) {
        const breaks: number[] = [];
        let printed = 0;
        while (printed < length + kept + 60) {
          printed += lines.shift()!.length;
          breaks.push(printed);
        }
        expect(breaks.length).toBeGreaterThan(1);
        expect(breaks).not.toContain(length + kept);
      }
      expect(lines).toEqual([]);
    }
  });

  it("prints a value of nothing but hyphens in full lines", async () => {
    const { typed } = await placesOf({ continuous: { bucket: "-".repeat(200) } });
    expect(typed.slice(1).join("")).toBe("-".repeat(200));
    expect(typed.length).toBeLessThan(6);
  });
});

describe("a place the paper cannot show letter for letter", () => {
  it.each<[string, PackCopies]>([
    ["an emoji", { continuous: { bucket: "copias-🍷" } }],
    ["letters the font lacks", { scheduled: { ...own, folder: "東京" } }],
    ["one bad place of two", { continuous: own, scheduled: { ...own, address: "https://東京" } }],
    ["a bad region", { continuous: { ...own, region: "東" } }],
    ["a character nobody can see", { continuous: { ...own, folder: "shop\u200b" } }],
    ["a space that is not the space bar's", { continuous: { ...own, folder: "my\u00a0shop" } }],
    ["an accent typed apart from its letter", { continuous: { ...own, folder: "cafe\u0301" } }],
  ])("prints no places and says why, for %s", async (_name, copies) => {
    const { places, typed, placesPrinted } = await placesOf(copies);
    expect(places).toBe(`${HEADING} The places have characters that cannot be printed here.`);
    expect(typed).toEqual([]);
    expect(placesPrinted).toBe(false);
  });

  it("still prints accents, symbols and spaces the font has", async () => {
    const folder = "/ ö ł·Ω_~%&+=@ /";
    const { typed, placesPrinted } = await placesOf({ continuous: { ...own, folder } });
    expect(typed.at(-1)!).toBe(folder);
    expect(placesPrinted).toBe(true);
  });

  it.each(LOCALES)("says why in %s", async (locale) => {
    const page = await placesOf({ continuous: { bucket: "東京" } }, { locale });
    expect(page.text.endsWith(PACK_WORDS[locale].recovery.unprintable)).toBe(true);
  });
});

describe("the work a long place takes", () => {
  afterEach(() => vi.restoreAllMocks());

  async function workOf(length: number) {
    const addPage = vi.spyOn(PDFDocument.prototype, "addPage");
    const widthOfString = vi.spyOn(PDFDocument.prototype, "widthOfString");
    const folder = "restaurant-folder/".repeat(length / 18 + 1).slice(0, length);
    const { placesPrinted } = await renderPlacedRecoveryPack(
      input({ continuous: { ...own, folder } }),
    );
    const work = {
      placesPrinted,
      pages: addPage.mock.calls.length,
      measured: widthOfString.mock.calls.reduce((sum, [text]) => sum + String(text).length, 0),
    };
    vi.restoreAllMocks();
    return work;
  }

  it("stops a trial size as soon as it runs onto a second sheet", async () => {
    const { placesPrinted, pages } = await workOf(90_000);
    expect(placesPrinted).toBe(false);
    // Two sheets at most for each of the six sizes, then the page without places twice.
    expect(pages).toBeLessThanOrEqual(6 * 2 + 2);
  });

  it("measures a value that fits in proportion to its length", async () => {
    const [short, long] = [await workOf(100), await workOf(900)];
    expect(long.placesPrinted).toBe(true);
    // Each of the 800 more characters is measured a few times on the scratch page and the real one.
    expect(long.measured - short.measured).toBeLessThan(800 * 12);
  });
});

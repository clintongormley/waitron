import { chmod, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AppError, type LegalAbout } from "@waitron/shared";
import {
  declarationRoot,
  type DeclarationPagesDeps,
  mountDeclarationPages,
  readDeclarationFolder,
} from "./declaration-pages.js";
import { mountGuidePages } from "./guide-pages.js";
import { DECLARATION_PAGE_WORDS } from "./i18n/declaration-page.js";
import type { Logger } from "./logger.js";
import { writeDeclarationFolder } from "./testing/declaration-folder.js";

let base: string;
let release: string;
let count = 0;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "declaration-pages-"));
  release = join(base, "release");
  await writeDeclarationFolder(release);
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

async function newFolder(
  ...args: Parameters<typeof writeDeclarationFolder> extends [string, ...infer Rest] ? Rest : never
): Promise<string> {
  count += 1;
  const dir = join(base, `folder-${count}`);
  await writeDeclarationFolder(dir, ...args);
  return dir;
}

type Kept = NonNullable<DeclarationPagesDeps["kept"]>;

function appFor(root: string, log: Logger = vi.fn(), kept?: Kept): Hono {
  const app = new Hono();
  mountDeclarationPages(
    app,
    kept === undefined ? { root, build: "test-build" } : { root, build: "test-build", kept },
    log,
  );
  app.get("*", (c) => c.text("spa", 200));
  return app;
}

function keptHolding(texts: Record<string, string>) {
  const reader = {
    versions: vi.fn(() => Promise.resolve(Object.keys(texts))),
    text: vi.fn((version: string) => Promise.resolve(texts[version] ?? null)),
  };
  return { reader, kept: () => reader };
}

async function runningFolder(version: string): Promise<string> {
  return newFolder({ version, releasedOn: "2026-10-22" }, undefined, version);
}

function between(text: string, open: string, close: string): string {
  const start = text.indexOf(open);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(close, start + open.length);
  expect(end).toBeGreaterThan(start);
  return text.slice(start + open.length, end);
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]!);
}

const ADDRESSES = ["/legal/declaration", "/legal/declaration.pdf", "/legal/declaration.txt"];

describe("declaration pages", () => {
  it("serves a release's declaration in the box page look, in Spanish", async () => {
    const app = appFor(release);
    const guides = new Hono();
    mountGuidePages(guides, { root: join(base, "no-guides") }, vi.fn());
    const response = await app.request("/legal/declaration", {
      headers: { "Accept-Language": "en" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain('<html lang="es">');
    expect(html).toContain("PRODUCER PERSON");
    expect(html).toContain(
      'href="/legal/declaration.pdf" download="waitron-1.2.3-declaration.pdf"',
    );
    expect(html).toContain(
      'href="/legal/declaration.txt" download="waitron-1.2.3-declaration.txt"',
    );
    expect(html).toContain("--wt-color-bg");
    const guide = await guides.request("/help/en/products");
    const policy = response.headers.get("content-security-policy");
    expect(policy).toBe(guide.headers.get("content-security-policy"));
    expect(policy).toContain("frame-ancestors 'self'");
  });

  it("the page holds the legal text whole", async () => {
    const html = await (await appFor(release).request("/legal/declaration")).text();
    const rendered = await readFile(join(release, "declaration.html"), "utf8");
    expect(html).toContain(between(rendered, "<body>\n", "\n</body>"));
    const text = await readFile(join(release, "declaration.txt"), "utf8");
    const shown = visibleText(html);
    const lines = text.split("\n").filter((line) => line.trim() !== "");
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) expect(shown).toContain(line.replace(/^- /, ""));
  });

  it("serves the PDF and the text exactly as written", async () => {
    const app = appFor(release);
    for (const [ext, type] of [
      ["pdf", "application/pdf"],
      ["txt", "text/plain; charset=utf-8"],
    ] as const) {
      const response = await app.request(`/legal/declaration.${ext}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(type);
      expect(response.headers.get("content-disposition")).toBe(
        `inline; filename="waitron-1.2.3-declaration.${ext}"`,
      );
      expect(response.headers.get("cache-control")).toBe("no-cache");
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.equals(await readFile(join(release, `declaration.${ext}`)))).toBe(true);
    }
  });

  it("/legal/about names the release and the build", async () => {
    const response = await appFor(release).request("/legal/about");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      release: { version: "1.2.3", releasedOn: "2026-10-22" },
      build: "test-build",
    });
  });

  it("with no folder, the three addresses say this build has none, and nothing is logged", async () => {
    const log = vi.fn();
    const app = appFor(join(base, "absent"), log);
    for (const address of ADDRESSES) {
      const english = await app.request(address);
      expect(english.status).toBe(404);
      expect(english.headers.get("vary")).toBe("Accept-Language");
      const englishHtml = await english.text();
      expect(englishHtml).toContain('<html lang="en">');
      expect(englishHtml).toContain(DECLARATION_PAGE_WORDS.en.noneTitle);
      expect(englishHtml).toContain(DECLARATION_PAGE_WORDS.en.none);
      const spanish = await app.request(address, { headers: { "Accept-Language": "es" } });
      expect(spanish.status).toBe(404);
      const spanishHtml = await spanish.text();
      expect(spanishHtml).toContain('<html lang="es">');
      expect(spanishHtml).toContain(DECLARATION_PAGE_WORDS.es.noneTitle);
    }
    const about = await app.request("/legal/about");
    expect(about.status).toBe(200);
    expect(await about.json()).toEqual({ release: null, build: "test-build" });
    expect(log).not.toHaveBeenCalled();
  });

  async function expectDamaged(root: string, file: string, code?: string): Promise<void> {
    for (const address of ADDRESSES) {
      const log = vi.fn();
      const app = appFor(root, log);
      const response = await app.request(address);
      expect(response.status).toBe(500);
      const html = visibleText(await response.text());
      expect(html).toContain(DECLARATION_PAGE_WORDS.en.damagedTitle);
      expect(html).toContain(DECLARATION_PAGE_WORDS.en.damaged);
      expect(html).not.toContain(DECLARATION_PAGE_WORDS.en.noneTitle);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]).toStrictEqual([
        "warn",
        "declaration.folder_damaged",
        code === undefined ? { file } : { file, code },
      ]);
      const spanish = await app.request(address, { headers: { "Accept-Language": "es" } });
      expect(visibleText(await spanish.text())).toContain(DECLARATION_PAGE_WORDS.es.damagedTitle);
    }
    const about = await appFor(root).request("/legal/about");
    expect(about.status).toBe(200);
    expect(await about.json()).toEqual({ release: null, build: "test-build" });
  }

  it.each(["release.json", "declaration.html", "declaration.pdf", "declaration.txt"])(
    "a folder without %s is damaged",
    async (file) => {
      const root = await newFolder();
      await unlink(join(root, file));
      await expectDamaged(root, file, "ENOENT");
    },
  );

  it.each([
    "{}",
    '{"version":"1.2","releasedOn":"2026-10-22"}',
    '{"version":"1.2.3","releasedOn":"2026-02-30"}',
    '{"version":"1.2.3","releasedOn":"22/10/2026"}',
    '{"version":1,"releasedOn":"2026-10-22"}',
    "null",
    "not json",
  ])("release.json %s is damaged", async (json) => {
    const root = await newFolder();
    await writeFile(join(root, "release.json"), json);
    await expectDamaged(root, "release.json");
  });

  it("a release.json naming another version is damaged", async () => {
    const root = await newFolder();
    await writeFile(
      join(root, "release.json"),
      JSON.stringify({ version: "9.9.9", releasedOn: "2026-10-22" }),
    );
    await expectDamaged(root, "declaration.txt");
  });

  it.each([
    ["11.2.3", "1.2.3"],
    ["1.2.30", "1.2.3"],
    // The library version the declaration names in another paragraph.
    ["1.2.3", "0.2.1"],
  ])(
    "a declaration stating %s beside a release.json naming %s is damaged",
    async (declared, named) => {
      const root = await newFolder(
        { version: named, releasedOn: "2026-10-22" },
        undefined,
        declared,
      );
      await expectDamaged(root, "declaration.txt");
    },
  );

  it("a declaration.txt stating its version on two 1.c) lines is damaged", async () => {
    const root = await newFolder();
    const text = await readFile(join(root, "declaration.txt"), "utf8");
    const line = text.split("\n").find((candidate) => candidate.startsWith("1.c) "))!;
    expect(line.endsWith(": 1.2.3")).toBe(true);
    await writeFile(join(root, "declaration.txt"), `${text}\n${line}\n`);
    await expectDamaged(root, "declaration.txt");
  });

  it.each(["<p>x</p>", "<body>\n<p>x</p>\n</body>\n<body>\n\n</body>", "\n</body><body>\n"])(
    "a declaration.html not in the renderer's shape is damaged: %s",
    async (html) => {
      const root = await newFolder();
      await writeFile(join(root, "declaration.html"), html);
      await expectDamaged(root, "declaration.html");
    },
  );

  it("a folder that is a file, or lies under one, is damaged", async () => {
    const file = join(base, "a-file");
    await writeFile(file, "x");
    await expectDamaged(file, ".");
    await expectDamaged(join(file, "declaration"), ".", "ENOTDIR");
  });

  it.skipIf(process.getuid?.() === 0)("a folder that cannot be read is damaged", async () => {
    const root = await newFolder();
    await chmod(root, 0o000);
    try {
      const log = vi.fn();
      const response = await appFor(root, log).request("/legal/declaration");
      expect(response.status).toBe(500);
      expect(log.mock.calls).toStrictEqual([
        ["warn", "declaration.folder_damaged", { file: "release.json", code: "EACCES" }],
      ]);
    } finally {
      await chmod(root, 0o755);
    }
  });

  it.each([
    "/legal",
    "/legal/",
    "/legal/declaration/",
    "/legal/declaration.PDF",
    "/legal/declaration.html",
    "/legal/x/y",
    "/legal/about/",
  ])("answers its own 404 at %s", async (address) => {
    const app = appFor(release);
    const response = await app.request(address);
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).not.toBe("spa");
    expect(html).toContain(DECLARATION_PAGE_WORDS.en.notFoundTitle);
    const spanish = await app.request(address, { headers: { "Accept-Language": "es" } });
    expect(await spanish.text()).toContain(DECLARATION_PAGE_WORDS.es.notFoundTitle);
  });

  it("a producer value with markup stays escaped", async () => {
    const root = await newFolder(undefined, {
      name: "Smith & Sons <Ltd>",
      taxId: "00000000T",
      address: "1 Example Street",
    });
    const html = await (await appFor(root).request("/legal/declaration")).text();
    expect(html).toContain("Smith &amp; Sons &lt;Ltd&gt;");
    expect(html).not.toContain("<Ltd>");
  });

  it("reads the folder beside the module when no root is given", async () => {
    const app = new Hono();
    mountDeclarationPages(app, { build: "test-build" }, vi.fn());
    const found = await readDeclarationFolder(declarationRoot());
    const about = (await (await app.request("/legal/about")).json()) as LegalAbout;
    expect(about.release).toEqual(
      found.kind === "release" ? { version: found.version, releasedOn: found.releasedOn } : null,
    );
  });

  it("finds its folder beside the module", () => {
    expect(declarationRoot()).toBe(fileURLToPath(new URL("./declaration/", import.meta.url)));
  });

  it("names the build from the environment when none is given", async () => {
    vi.stubEnv("WAITRON_BUILD_ID", "env-build");
    try {
      const app = new Hono();
      mountDeclarationPages(app, { root: release }, vi.fn());
      expect(await (await app.request("/legal/about")).json()).toEqual({
        release: { version: "1.2.3", releasedOn: "2026-10-22" },
        build: "env-build",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("earlier declarations kept by the venue", () => {
  const TEXTS = {
    "1.0.0": "Declaration 1.0.0\nkept & <exact>\n",
    "1.1.0": "Declaration 1.1.0\n",
    "1.2.0": "Declaration 1.2.0\n",
    "1.3.0": "Declaration 1.3.0\n",
  };

  it("lists earlier versions beneath the declaration", async () => {
    const root = await runningFolder("1.2.0");
    const { kept } = keptHolding(TEXTS);
    const html = await (await appFor(root, vi.fn(), kept).request("/legal/declaration")).text();
    const downloads = html.indexOf('href="/legal/declaration.txt"');
    const heading = html.indexOf("<h2>Versiones anteriores</h2>");
    expect(downloads).toBeGreaterThan(0);
    expect(heading).toBeGreaterThan(downloads);
    const links = html.slice(heading).match(/<a href="\/legal\/declaration\/[^"]*">[^<]*<\/a>/g);
    expect(links).toStrictEqual([
      '<a href="/legal/declaration/1.0.0.txt">Waitron 1.0.0</a>',
      '<a href="/legal/declaration/1.1.0.txt">Waitron 1.1.0</a>',
    ]);
    expect(html).not.toContain("/legal/declaration/1.2.0.txt");
    expect(html).not.toContain("/legal/declaration/1.3.0.txt");
  });

  it("lists earlier versions by their numbers, not as text, whatever order they are kept in", async () => {
    const root = await runningFolder("1.11.0");
    const kept = () => ({
      versions: () => Promise.resolve(["1.10.0", "1.2.0", "1.9.0", "1.0.0"]),
      text: () => Promise.resolve(null),
    });
    const html = await (await appFor(root, vi.fn(), kept).request("/legal/declaration")).text();
    const listed = [...html.matchAll(/<a href="\/legal\/declaration\/([^"]*)\.txt">/g)].map(
      (match) => match[1],
    );
    expect(listed).toStrictEqual(["1.0.0", "1.2.0", "1.9.0", "1.10.0"]);
  });

  it("tells apart versions whose parts are past what a number holds exactly", async () => {
    const root = await runningFolder("9007199254740993.0.0");
    const kept = () => ({
      versions: () => Promise.resolve(["9007199254740993.0.0", "9007199254740992.0.0"]),
      text: () => Promise.resolve(null),
    });
    const html = await (await appFor(root, vi.fn(), kept).request("/legal/declaration")).text();
    const listed = [...html.matchAll(/<a href="\/legal\/declaration\/([^"]*)\.txt">/g)].map(
      (match) => match[1],
    );
    expect(listed).toStrictEqual(["9007199254740992.0.0"]);
  });

  it("lists and serves the release candidate declaration from its stable release", async () => {
    const root = await runningFolder("1.3.0");
    const text = "Declaration 1.3.0-rc.1\n";
    const { kept } = keptHolding({ "1.3.0-rc.1": text });
    const app = appFor(root, vi.fn(), kept);
    const html = await (await app.request("/legal/declaration")).text();
    expect(html).toContain('href="/legal/declaration/1.3.0-rc.1.txt"');
    const download = await app.request("/legal/declaration/1.3.0-rc.1.txt");
    expect(download.status).toBe(200);
    expect(await download.text()).toBe(text);
  });

  it("shows no list when no earlier version is kept", async () => {
    const root = await runningFolder("1.2.0");
    const plain = await (await appFor(root).request("/legal/declaration")).text();
    const onlyRunning = keptHolding({ "1.2.0": TEXTS["1.2.0"] }).kept;
    const nothingOpen = () => undefined;
    for (const kept of [onlyRunning, nothingOpen]) {
      const response = await appFor(root, vi.fn(), kept).request("/legal/declaration");
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(plain);
    }
  });

  it("serves an earlier version's kept text", async () => {
    const absent = join(base, "absent-running");
    const broken = await newFolder();
    await unlink(join(broken, "declaration.pdf"));
    for (const root of [await runningFolder("1.2.0"), absent, broken]) {
      const response = await appFor(root, vi.fn(), keptHolding(TEXTS).kept).request(
        "/legal/declaration/1.0.0.txt",
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(response.headers.get("content-disposition")).toBe(
        'inline; filename="waitron-1.0.0-declaration.txt"',
      );
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(await response.text()).toBe(TEXTS["1.0.0"]);
    }
  });

  it("answers not found for a version it has not kept", async () => {
    const root = await runningFolder("1.2.0");
    const { reader, kept } = keptHolding(TEXTS);
    const app = appFor(root, vi.fn(), kept);
    const es = { headers: { "Accept-Language": "es" } };
    for (const address of [
      "/legal/declaration/9.9.9.txt",
      "/legal/declaration/1.0.txt",
      "/legal/declaration/01.0.0.txt",
      "/legal/declaration/..%2Fx.txt",
      "/legal/declaration/1.0.0",
      "/legal/declaration/1.0.0.pdf",
    ]) {
      const response = await app.request(address, es);
      expect(response.status).toBe(404);
      expect(await response.text()).toContain(DECLARATION_PAGE_WORDS.es.notFoundTitle);
    }
    expect(reader.text.mock.calls).toStrictEqual([["9.9.9"]]);
    const closed = await appFor(root, vi.fn(), () => undefined).request(
      "/legal/declaration/1.0.0.txt",
      es,
    );
    expect(closed.status).toBe(404);
    expect(await closed.text()).toContain(DECLARATION_PAGE_WORDS.es.notFoundTitle);
    const none = await appFor(root).request("/legal/declaration/1.0.0.txt", es);
    expect(none.status).toBe(404);
    expect(await none.text()).toContain(DECLARATION_PAGE_WORDS.es.notFoundTitle);
  });

  it("a failed read of the kept list still shows the running declaration", async () => {
    const root = await runningFolder("1.2.0");
    const plain = await (await appFor(root).request("/legal/declaration")).text();
    const log = vi.fn();
    const kept = () => ({
      versions: () => Promise.reject(new AppError("storage.disk_full", {})),
      text: () => Promise.resolve(null),
    });
    const response = await appFor(root, log, kept).request("/legal/declaration");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(plain);
    expect(log.mock.calls).toStrictEqual([
      ["warn", "declaration.kept_read_failed", { errorCode: "storage.disk_full" }],
    ]);
  });

  it("a failed read of a kept text answers that the declaration cannot be shown", async () => {
    const root = await runningFolder("1.2.0");
    const log = vi.fn();
    const kept = () => ({
      versions: () => Promise.resolve(["1.0.0"]),
      text: () => Promise.reject(new AppError("storage.disk_full", {})),
    });
    const response = await appFor(root, log, kept).request("/legal/declaration/1.0.0.txt", {
      headers: { "Accept-Language": "es" },
    });
    expect(response.status).toBe(500);
    const html = await response.text();
    expect(html).toContain(DECLARATION_PAGE_WORDS.es.damagedTitle);
    expect(html).not.toContain(DECLARATION_PAGE_WORDS.es.damaged);
    expect(log.mock.calls).toStrictEqual([
      ["warn", "declaration.kept_read_failed", { errorCode: "storage.disk_full" }],
    ]);
  });
});

import { mountCloudSignInCallback } from "./cloud-sign-in-callback.js";
import { cloudSignInCallbackCopy } from "./i18n/cloud-sign-in-callback.js";
const previewLocales = ["ca-ES", "ca-ES-valencia"] as const;

vi.mock("./login-locale.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./login-locale.js")>();
  return {
    ...actual,
    resolveLoginLocale: (...args: Parameters<typeof actual.resolveLoginLocale>) =>
      previewLocales.find((locale) => locale === args[0]) ?? actual.resolveLoginLocale(...args),
  };
});

it.each(previewLocales)(
  "keeps %s on both Cloud returns and missing declarations",
  async (locale) => {
    const headers = { "Accept-Language": locale };
    for (const setup of [true, false]) {
      const app = new Hono();
      mountCloudSignInCallback(app, () => true, setup);
      const html = await (await app.request("/cloud/pairing/callback", { headers })).text();
      expect(html).toContain(`<html lang="${locale}">`);
      expect(html).toContain(cloudSignInCallbackCopy[locale][setup ? "setup" : "installed"]);
    }
    const response = await appFor(join(base, "absent")).request("/legal/declaration", { headers });
    expect(await response.text()).toContain(DECLARATION_PAGE_WORDS[locale].noneTitle);
  },
);

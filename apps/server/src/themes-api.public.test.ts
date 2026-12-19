import { Hono } from "hono";
import { sql } from "drizzle-orm";
import * as menu from "@waitron/menu";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { CORE_MIGRATIONS, customThemes, mediaFonts } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { isVenueThemeAnswer, type ThemeChoices } from "@waitron/ui-core/theme";
import { customerMenuTestFont } from "./testing/customer-menu-font.js";
import { mountThemesApi } from "./themes-api.js";
import { WAITRON_THEME_ANSWER, forgetVenueTheme, venueThemeAnswer } from "./venue-theme.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const LEMON: ThemeChoices = {
  brandColor: "#f2d300",
  brandFix: {},
  background: "neutral",
  corners: "standard",
  logo: null,
  handSet: { light: {}, dark: {} },
  textScale: 100,
  text: {},
};

function app(): Hono {
  const hono = new Hono();
  mountThemesApi(hono, { db: suite.db }, () => {});
  return hono;
}

beforeEach(() => {
  forgetVenueTheme();
});

describe("GET /api/theme", () => {
  it("answers Waitron's sheet with no session and no theme in use", async () => {
    const res = await app().request("/api/theme");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual(WAITRON_THEME_ANSWER);
  });

  it("serves the theme in use: the lemon brand (#f2d300)", async () => {
    const { logo: _, ...theme } = LEMON;
    void _;
    const [row] = await suite.db
      .insert(customThemes)
      .values({ name: "Lemon", nameKey: "lemon", inUse: 1, theme })
      .returning({ id: customThemes.id });
    const res = await app().request("/api/theme");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual(venueThemeAnswer({ inUse: { id: row!.id, choices: LEMON }, logo: null }));
    expect(body).not.toEqual(WAITRON_THEME_ANSWER);
  });

  it("embeds only the active font without its file name and forgets it on reset", async () => {
    const font = customerMenuTestFont();
    const family = `font-${font.hash}`;
    const { logo: _, ...plain } = LEMON;
    void _;
    const theme = { ...plain, text: { family } };
    await suite.db.insert(mediaFonts).values(font);
    await suite.db.insert(customThemes).values({ name: "Bar", nameKey: "bar", inUse: null, theme });
    const read = async () =>
      (await app().request("/api/theme")).json() as Promise<typeof WAITRON_THEME_ANSWER>;
    expect(await read()).toEqual(WAITRON_THEME_ANSWER);
    await suite.db.update(customThemes).set({ inUse: 1 });
    const reads = vi.spyOn(menu, "readCustomerMenuFont");
    onTestFinished(() => {
      reads.mockRestore();
    });
    const active = await read();
    expect(active.css.startsWith("@font-face")).toBe(true);
    expect(active.css).toContain(`font-family:"${family}"`);
    expect(active.css).toContain("font-display:swap");
    expect(active.css).toContain("data:font/woff2;base64," + font.bytes.toString("base64"));
    expect(active.css).not.toContain(font.name);
    expect(await read()).toEqual(active);
    expect(reads).toHaveBeenCalledOnce();
    await suite.db.update(customThemes).set({ theme: plain });
    const reset = await read();
    expect(reset.hash).not.toBe(active.hash);
    expect(reset.css).not.toContain("data:font");
  });

  it("the answer passes the browser's check, with and without a theme in use", async () => {
    const { logo: _, ...theme } = LEMON;
    void _;
    const without = await (await app().request("/api/theme")).json();
    expect(isVenueThemeAnswer(without)).toBe(true);
    await suite.db
      .insert(customThemes)
      .values({ name: "Lemon", nameKey: "lemon", inUse: 1, theme });
    const lemon = await (await app().request("/api/theme")).json();
    expect(lemon).not.toEqual(without);
    expect(isVenueThemeAnswer(lemon)).toBe(true);
  });

  it.each(["{broken", '{"tokens":{}}'])(
    "serves Waitron's sheet for a stored document this release cannot use: %s",
    async (text) => {
      await suite.db.run(
        sql`insert into custom_themes (id, name, name_key, in_use, theme, updated_at)
            values ('5d9f0a8e-1c2b-4e3d-8f4a-6b7c8d9e0f1a', 'Stored', 'stored', 1, ${text},
                    '2026-10-21T00:00:00.000Z')`,
      );
      const res = await app().request("/api/theme");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(WAITRON_THEME_ANSWER);
    },
  );
});

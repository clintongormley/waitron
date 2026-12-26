# Noto Sans

Invoice PDFs embed this font, and invoice raster pages draw its glyph outlines. The file is the
unmodified variable Noto Sans TTF from Google's fonts repository, at commit
`8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5`:

- [Font source](https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/notosans/NotoSans%5Bwdth,wght%5D.ttf)
- [Licence source](https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/notosans/OFL.txt)

Font SHA-256: `bfb7bb691513f12e734dc346c03a03f784912432d7e3fa8e56efcf906fe86b3d`.
Licence SHA-256: `cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a`.
Both files were compared byte for byte with those pinned upstream URLs on 2026-10-07.

`OFL.txt` contains the font's copyright notice and SIL Open Font License, Version 1.1.
The source font lives at `apps/server/src/assets/invoice-noto-sans.ttf`; the server build copies it
beside its bundles in `dist/assets/`, and the image copies it to `/app/assets/`.

The browser register renderer uses the same unmodified font bytes, copied to
`packages/fiscal-verifactu/src/assets/register-noto-sans.ttf`. Vite emits this local asset beside
the web bundle. The register's PDF embeds a subset of the font; this same OFL notice covers the
copied source. Both source files have the SHA-256 above (`shasum -a 256` on 2026-10-16).

Invoice pages and tables' QR labels draw bold text in the unmodified static Noto Sans Bold, version 2.015, from the
`NotoSans-v2.015` release of `notofonts/latin-greek-cyrillic`: the file
`NotoSans/unhinted/ttf/NotoSans-Bold.ttf` inside the release archive.

- [Release archive](https://github.com/notofonts/latin-greek-cyrillic/releases/download/NotoSans-v2.015/NotoSans-v2.015.zip)

Archive SHA-256: `0c34df072a3fa7efbb7cbf34950e1f971a4447cffe365d3a359e2d4089b958f5`.
Bold font SHA-256: `87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9`.
The archive's `OFL.txt` is byte for byte the `OFL.txt` here (`cmp`, 2026-11-23). The source font
lives at `apps/server/src/assets/invoice-noto-sans-bold.ttf` and is built and shipped beside the
regular face, at `/app/assets/invoice-noto-sans-bold.ttf` in the image.

## Customer menu web subset

Build `apps/customer-menu/src/assets/menu-noto-sans.woff2` from the pinned invoice TTF above.
The Latin and Latin Extended subset is 172,376 bytes. Its SHA-256 is
`b8aefb40f77cf2f91c0b97b538c57da1e645c930b7bfbade4a6fb35fc7273888`.

```sh
uv run --no-project --python 3.13.12 --with fonttools==4.61.1 --with brotli==1.2.0 \
  pyftsubset apps/server/src/assets/invoice-noto-sans.ttf \
  --unicodes=U+0000-00FF,U+0100-024F,U+0300-036F,U+1E00-1EFF,U+2000-206F,U+20AC \
  --flavor=woff2 --output-file=apps/customer-menu/src/assets/menu-noto-sans.woff2
```

Vite gives the subset a content-hashed name in the customer menu build. The same subset also
ships in the dashboard build for the customer menu preview. Both use the notice in `OFL.txt`.

## ui test phone subset

Build `packages/ui/test/fonts/phone-noto-sans.ttf` from the pinned invoice TTF above. The ui
package's tests load it for their phone-width checks; it is never shipped. The subset keeps both
variation axes and is 209,564 bytes. Its SHA-256 is
`99c90b0e086d700b9cf7c4db5f968c8cb7ff05cd159338465e50f2839c8ef5aa`.

```sh
uv run --no-project --python 3.13.12 --with fonttools==4.61.1 \
  pyftsubset apps/server/src/assets/invoice-noto-sans.ttf \
  --unicodes=U+0000-017F,U+2000-206F,U+20AC,U+2190-21FF,U+2212,U+22EE,U+2500-257F,U+25A0-25FF \
  --layout-features='*' --name-IDs='*' --name-languages='*' --notdef-outline \
  --output-file=packages/ui/test/fonts/phone-noto-sans.ttf
```

`packages/ui/test/fonts/OFL.txt` is a byte-for-byte copy of the `OFL.txt` here.

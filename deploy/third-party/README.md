# Third-party software in the Waitron box image

The box image carries software written by others under their own licences. This folder is
copied to `/app/third-party/` in the image (`deploy/Dockerfile`). It covers libvips, Litestream, versitygw,
the Iosevka font receipt text is drawn from, the Noto Sans invoice font, the Moby template the print agent's AppArmor
profile is copied from, the Material Symbols icons the web apps carry, the Google Sans font and
Google's "G" on the dashboard's Sign in with Google button, and npm packages bundled into the
server and web apps. The print-agent image, built by the same `deploy/Dockerfile`, has its own
`/app/third-party/` with notices for its bundled npm packages and Python packages.

For the installer, disk and container operating systems, see “Keep the sources for a box
release” in `docs/operations/release.md` and the separate written offer in
`deploy/box/source-offer.md` in the Waitron source tree.

## Nutrition icons

The web apps register the shared allergen and diet icon paths from Erudus, Pictogrammers
and Material Symbols. `nutrition-icons/README.md` records the pinned sources and adaptations;
that directory carries Erudus's MIT notice and Pictogrammers' notice. The Apache 2.0 licence
is in `licenses/Apache-2.0.txt`.

## Bundled npm packages

Each server JavaScript bundle ships its own `/app/third-party/npm/server/<bundle>.js.NOTICES.txt`.
The till, dashboard and setup each ship a `/app/third-party/npm/<app>/THIRD-PARTY-NOTICES.txt`.
The print-agent image ships `/app/third-party/npm/print-agent/print-agent.js.NOTICES.txt`.
`scripts/bundle-node.mjs` reads esbuild's input list, and the three Vite builds read the modules in
their emitted JavaScript chunks. The generator (`scripts/npm-bundle-notices.mjs`) copies the
installed package's licence and notice files into the generated text, grouped by name and version.
The image build fails when a bundled package has no local notice and no pinned fallback.

For packages without local licence files, exact name-and-version fallback files live in
`npm-fallback/`. These include the invoice renderer's brotli, dfa and fontkit dependencies,
beside the QR generator, Nodable entities, Drizzle ORM and internal AWS SDK packages. The QR generator text comes from its
upstream tag at commit `83b7e8fe3fddd3b0368dbafd6ce56995bd25e3c8`.
The Nodable text comes from its matching upstream `val-parsers` tag. The AWS SDK and Drizzle package
manifests state Apache-2.0; their fallback files reproduce `licenses/Apache-2.0.txt`.
When upgrading one of these packages, check its new tarball and provide a new pinned fallback if
it still has no licence file.

## libvips and the libraries built into it

The server shrinks uploaded photos with sharp (Apache-2.0). sharp loads libvips 8.18.8 at run
time as a separate shared library, `libvips-cpp.so.8.18.8`, from the npm package
`@img/sharp-libvips-linux-x64` or `@img/sharp-libvips-linux-arm64`, version 1.3.5. libvips is
licensed LGPL-3.0-or-later, and several libraries built into that file are LGPL too.

- `libvips/NOTICES.md` is that package's own licensing list: every library built into the file
  and the licence each is used under. `libvips/versions.json` names each library's version.
- `licenses/LGPL-3.0.txt` and `licenses/GPL-3.0.txt` are the licence texts. The LGPL version 3
  incorporates the terms of the GPL version 3, so both are provided.

The file is at `/app/node_modules/@img/sharp-libvips-linux-<arch>/lib/libvips-cpp.so.8.18.8`
in the image, where it can be replaced by a modified build of the same library.

### Written offer of source code

"The source code" below means the complete corresponding source code of libvips 8.18.8 and of
every library that `libvips/NOTICES.md` lists as used under the LGPL, in the versions
`libvips/versions.json` names, as built into `@img/sharp-libvips-linux-x64` and
`@img/sharp-libvips-linux-arm64` 1.3.5.

**On a box Waitron supplied.** This offer is valid for at least three years, and for as long as
Waitron offers spare parts or customer support for that model of box. Waitron will give anyone
who possesses this image either a copy of the source code on a durable physical medium
customarily used for software interchange, for a price no more than Waitron's reasonable cost
of physically performing this conveying of source, or access to copy the source code from a
network server at no charge. Ask at info@waitron.io.

**Downloaded from a container registry.** Waitron offers the source code for the image as
published there at no further charge, for as long as that image is offered for download. Ask at
info@waitron.io, naming the image's tag.

These are the terms of sections 6(b) and 6(d) of the GNU General Public License version 3, which
the LGPL version 3 incorporates.

## The print agent's AppArmor profile

`deploy/apparmor/waitron-print-agent` is not in either image: `waitron.sh install` copies it to
`/etc/apparmor.d/waitron-print-agent` on the box itself. Everything in it above its D-Bus section is
copied from Moby's `docker-default` template, `apparmor/template.go` in
<https://github.com/moby/profiles> at commit `f0494f1fbb1bbaf2e1b02ee20aab206f32456a63`,
Copyright The Moby Authors, licensed under the Apache License, Version 2.0. The profile's own header
says so and gives the licence's address, <https://www.apache.org/licenses/LICENSE-2.0>, because that
header is the only part of this notice that reaches `/etc/apparmor.d`.

- `licenses/Apache-2.0.txt` is that licence.

## Material Symbols icons

The dashboard, till and setup web apps, served from `/app/web/` in the image, carry icon paths
adapted from Google's Material Symbols icon set (<https://fonts.google.com/icons>), Copyright
Google, licensed under the Apache License, Version 2.0: some of the dashboard's icons in
`apps/dashboard/src/icons.ts`, the shared `account-person` path in
`packages/ui-core/src/components/wt-icon.ts`, the shared `check` path in `packages/ui/src/components/wt-icon.ts`
used by choice tiles and dropdowns, the shared `home` path there used by the till menu's path, the shared `backspace` path there drawn on the till keypad's backspace key, and the `allergies`
mark in `packages/ui-core/src/nutrition-icons.ts`, registered by the dashboard and till.
The shared action menus, the shared `pencil` icon (which reuses the menus' `menu-edit` path) and the
Help switch use outlined paths in `packages/ui/src/components/wt-icon.ts`,
`packages/ui-core/src/components/wt-icon.ts` (for `menu-retry`)
and `packages/ui/src/components/wt-help-switch.ts`, adapted from Google material-design-icons
revision `10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7`.
The source notes beside these paths identify their licences.

- `licenses/Apache-2.0.txt` is that licence.

## CUPS raster encoding

The server's PWG and Apple Raster encoders adapt CUPS's page headers and row compression
for grey A4 pages. `cups-raster/NOTICES.txt` names the upstream source and its copyright holders;
`licenses/Apache-2.0.txt` carries the licence. Both ship under `/app/third-party/`.

## Noto Sans

The server embeds Noto Sans in invoice PDFs and draws its glyph outlines for invoice raster pages.
The browser register renderer also embeds this font in its recovery PDF, from a local web asset.
The customer menu and its dashboard preview use a local Latin WOFF2 subset when Noto Sans is chosen.
The font is shipped at `/app/assets/invoice-noto-sans.ttf` under the SIL Open Font License, Version 1.1.
Bold invoice text and tables' QR labels use the static Noto Sans Bold, shipped at `/app/assets/invoice-noto-sans-bold.ttf`
under the same licence (SHA-256 `87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9`).
`noto-sans/OFL.txt` is its unmodified upstream copyright and licence notice.
`noto-sans/README.md` records the pinned font source, checksums and build paths.

## Recovery pack mono font

Recovery packs embed Noto Sans Mono for codes, addresses and key names. The server font ships
at `/app/assets/invoice-noto-sans-mono.ttf`; browser builds carry the same bytes as a local asset.
`noto-sans-mono/OFL.txt` carries the unmodified copyright and SIL Open Font License, Version 1.1.
`noto-sans-mono/README.md` records the pinned source and checksums.

## Google Sans

The dashboard web app, served from `/app/web/dashboard/` in the image, carries the font Google
Sans Medium for its Sign in with Google button, in `assets/` under a name beginning
`google-sans-medium-latin`, built from `apps/dashboard/src/assets/google-sans-medium-latin.woff2`
(SHA-256 `4d71eed21cc1dc806f17ef26749c5376980b27bed7996c0546de5a9e54688b81`): the latin subset of
weight 500. It is the file that Google Fonts' answer to
<https://fonts.googleapis.com/css2?family=Google+Sans:wght@500> names for the latin subset,
<https://fonts.gstatic.com/s/googlesans/v71/4Ua_rENHsxJlGDuGo1OIlJfC6l_24rlCK1Yo_Iqcsih3SAyH6cAwhX9RFD48TE63OOYKtrw2IJllpynAFyo4R4o.woff2>
(fetched again on 2026-10-03, and the bytes matched:
`curl -sL <that URL> | cmp - apps/dashboard/src/assets/google-sans-medium-latin.woff2` exits 0). Copyright 2025 The
Google Sans Project Authors (https://github.com/googlefonts/googlesans). It is licensed under the SIL Open Font License,
Version 1.1.

- `google-sans/OFL.txt` is that licence with the font's copyright line, copied unchanged from
  `ofl/googlesans/OFL.txt` in Google's fonts repository (<https://github.com/google/fonts>) at
  commit `fc0842ce25d003e57a2fc72cd4c4a6af6175a2cc`. On 2026-10-03
  `curl -sL https://raw.githubusercontent.com/google/fonts/fc0842ce25d003e57a2fc72cd4c4a6af6175a2cc/ofl/googlesans/OFL.txt | cmp - deploy/third-party/google-sans/OFL.txt`
  exited 0.

## Google "G" mark

The dashboard web app, served from `/app/web/dashboard/` in the image, carries Google's "G" for its
Sign in with Google button, in `assets/` under a name beginning `google-g`, built from
`apps/dashboard/src/assets/google-g.svg`. It is the "G" from the download bundle of
Google's sign-in branding guidelines (<https://developers.google.com/identity/branding-guidelines>),
used as those guidelines describe. Google and the Google "G" logo are trademarks of Google LLC.

## The print agent's Python

The print-agent image installs Debian's `python3-minimal` to run the agent's Bluetooth sender,
`rfcomm-send.py`. Its build lists the packages that install adds to the slim Node base image,
`python3-minimal` and what it pulls in, and copies each one's Debian copyright file, which states
the package's copyright and licences, into `/app/third-party/python3-minimal/` in that image, as
`<package>/copyright`. `PACKAGES.txt` in the same folder names each of those packages and the
version installed. The build fails if the list does not include `python3-minimal`, or if a listed
package has no copyright file.

## Iosevka Term Bold

Receipt-printer text is drawn as pictures, from a table of letter pictures derived
from the font Iosevka Term Bold, release 34.9.0, Copyright (c) 2015-2026, Renzhi Li (aka. Belleve
Invis). The image carries no Iosevka font file, only that table, which is compiled into the server. The
font and the table derived from it are licensed under the SIL Open Font License, Version 1.1.

- `iosevka/LICENSE.md` is that licence with the font's copyright line, copied unchanged from the
  font's repository at the release's tag.
- `iosevka/README.md` says where the font came from, with the SHA-256 of each file, and how the
  table was made from it.

## Litestream

The server streams the venue's database to the owner's storage bucket with Litestream 0.5.18,
which it runs as a separate program, `/usr/local/bin/litestream` in the image. It is the
unmodified release binary the Litestream project publishes for its tag `v0.5.18`
(<https://github.com/benbjohnson/litestream>), and the image build checks it against that
release's published SHA-256 before installing it. Litestream is licensed under the Apache License,
Version 2.0.

- `licenses/Apache-2.0.txt` is that licence, copied from the `LICENSE` file at the tag.
- `litestream/NOTICES.txt` holds the licence and notice files of everything built into the binary:
  the Go standard library and runtime, and every Go module the binary lists as built in. Its header
  names the Litestream version and the command that produced it,
  `node scripts/litestream-notices.mjs`, which reads the module list from `go version -m` run on
  the pinned Linux binaries and copies each module's files from the Go module proxy unchanged,
  except that a text with no final newline is given one.

To regenerate it when the pinned version changes, set `v` to the new version and the two sums to
the SHA-256 values `deploy/Dockerfile`'s `litestream` stage pins for the `x86_64` and `arm64`
assets, then run this from the repository root:

```sh
v=0.5.18
sum_x86_64=<the x86_64 sum from deploy/Dockerfile's litestream stage>
sum_arm64=<the arm64 sum from deploy/Dockerfile's litestream stage>
d=$(mktemp -d)
for arch in x86_64 arm64; do
  curl -fsSL -o "$d/$arch.tar.gz" \
    "https://github.com/benbjohnson/litestream/releases/download/v$v/litestream-$v-linux-$arch.tar.gz"
done
printf '%s  %s\n' "$sum_x86_64" "$d/x86_64.tar.gz" "$sum_arm64" "$d/arm64.tar.gz" | sha256sum -c -
for arch in x86_64 arm64; do
  mkdir "$d/$arch" && tar -xzf "$d/$arch.tar.gz" -C "$d/$arch" litestream
  go version -m "$d/$arch/litestream" > "$d/mods-$arch.txt"
done
node scripts/litestream-notices.mjs deploy/third-party/litestream/NOTICES.txt \
  "$d/mods-x86_64.txt" "$d/mods-arm64.txt"
```

The Go toolchain that runs `go version -m` need not be the one the binaries were built with.
Measured 2026-09-24: a go1.25.1 toolchain read binaries built with go1.25.14.

## versitygw

A spare box runs versitygw 1.8.0, an S3 server, as the store the main box streams its database to.
It is a separate program, `/usr/local/bin/versitygw` in the image: the unmodified release binary the
versitygw project publishes for its tag `v1.8.0` (<https://github.com/versity/versitygw>), and the
image build checks it against the SHA-256 that `deploy/Dockerfile`'s `versitygw` stage pins before
installing it. versitygw is licensed under the Apache License, Version 2.0: the release's `LICENSE`
file opens "Apache License" over "Version 2.0, January 2004".

- `licenses/Apache-2.0.txt` is that licence; the release's `LICENSE` file differs from it only in
  lacking its first, blank, line.
- `versitygw/NOTICE` is the release's own `NOTICE` file, copied unchanged from the release tarball.
- `versitygw/NOTICES.txt` holds the licence and notice files of everything built into the binary:
  the Go standard library and runtime, and every Go module the binary lists as built in. Its header
  names the versitygw version and the command that produced it,
  `node scripts/go-binary-notices.mjs versitygw`, which works as Litestream's does above.

To regenerate both when the pinned version changes, set `v` to the new version and the two sums to
the SHA-256 values `deploy/Dockerfile`'s `versitygw` stage pins for the `x86_64` and `arm64`
assets, then run this from the repository root. Go need not be installed: `go version -m` runs in
a `golang` container, which `--rm` removes when it exits.

```sh
v=1.8.0
sum_x86_64=<the x86_64 sum from deploy/Dockerfile's versitygw stage>
sum_arm64=<the arm64 sum from deploy/Dockerfile's versitygw stage>
d=$(mktemp -d)
for arch in x86_64 arm64; do
  curl -fsSL -o "$d/$arch.tar.gz" \
    "https://github.com/versity/versitygw/releases/download/v$v/versitygw_v${v}_Linux_$arch.tar.gz"
done
printf '%s  %s\n' "$sum_x86_64" "$d/x86_64.tar.gz" "$sum_arm64" "$d/arm64.tar.gz" | shasum -a 256 -c -
for arch in x86_64 arm64; do
  mkdir "$d/$arch" && tar -xzf "$d/$arch.tar.gz" -C "$d/$arch" --strip-components=1
  docker run --rm --network none -v "$d/$arch:/w:ro" golang:1.26-alpine \
    go version -m /w/versitygw > "$d/mods-$arch.txt"
done
cp "$d/x86_64/NOTICE" deploy/third-party/versitygw/NOTICE
node scripts/go-binary-notices.mjs versitygw "$v" deploy/third-party/versitygw/NOTICES.txt \
  "$d/mods-x86_64.txt" "$d/mods-arm64.txt"
```

The same container serves for Litestream's steps above on a machine without Go. Measured
2026-11-10: the go1.26.10 toolchain in `golang:1.26-alpine` read the versitygw binaries, built with
go1.27.1, and the Litestream ones, whose notice it regenerated unchanged.

## The installed box's start files

An installed box and its USB stick start through Debian's own signed files. `deploy/box/build.sh`
takes them out of Debian 13's packages without installing those packages, and puts their Debian
copyright files in the system's `/app/third-party/usr/share/doc/<package>/copyright`.

| File on the start partition | Package                                                                                   | Copyright files                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `BOOTX64.EFI` (shim)        | [shim-signed](https://packages.debian.org/trixie/shim-signed)                             | `shim-signed`, and `shim-unsigned` for shim's full licence texts     |
| `mmx64.efi` (MokManager)    | [shim-helpers-amd64-signed](https://packages.debian.org/trixie/shim-helpers-amd64-signed) | `shim-helpers-amd64-signed`, `shim-unsigned`                         |
| `grubx64.efi` (GRUB)        | [grub-efi-amd64-signed](https://packages.debian.org/trixie/grub-efi-amd64-signed)         | `grub-efi-amd64-signed`, and `grub-common` from the installed system |

## Host upgrade runtime

`scripts/box/upgrades/bootstrap.sh` downloads pinned Node.js 26.15.1 for a Linux host, verifies its archive checksum, and retains the complete archive tree at `<host-dir>/node-v26.15.1`, including its `LICENSE` and bundled notices.

| Source                                                                   | Source wording                                                       | What the bootstrap retains                                                            |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [26.15.1 checksum list](https://nodejs.org/dist/v26.15.1/SHASUMS256.txt) | `node-v26.15.1-linux-arm64.tar.xz`, `node-v26.15.1-linux-x64.tar.xz` | The matching ARM64 or x64 archive, checked against the checksum pinned in the script. |
| The verified archive's `LICENSE`                                         | “Node.js is licensed for use as follows:”                            | The upstream licence file beside the installed binary.                                |

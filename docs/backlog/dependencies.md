# Dependency upgrades — detail

The open entries are listed in [the backlog](../backlog.md), under "Dependency upgrades". This file holds
their full text.

## Collapse the two TypeScript entries back into one, once typescript-eslint supports version 7

Left open by #460.

Packages run `tsc` at 7; the repository root resolves the name `typescript` to
`npm:@typescript/typescript6` so typescript-eslint keeps the version 6 API it still reads.
typescript-eslint tracks the work in its issue 10940, and the message it prints today names
version **7.1** as the target. When a release supports it, the root entry goes back to a plain
`^7` range and the alias disappears. Every root script that imports `typescript`
(`git grep -l 'from "typescript"' -- scripts`) uses the version 6 API, so they have to be ported,
or the alias kept for them, before that move. The arrangement is in
[ci-and-gates.md](../developers/ci-and-gates.md) → _Two TypeScript compilers are installed, and that is deliberate_.

## A Vitest 5 retry has to re-measure mutation — nothing about Stryker 10 settles it

Left open by #447.

Vitest 5 was
abandoned because Stryker 9.6.1 kills almost nothing under it in `packages/fiscal` and
`packages/shared` (stryker-js#6210). Stryker 10.0.0's release notes mention neither issue,
and nothing here was run under Vitest 5, so the question is untouched rather than resolved. A
retry removes the Vitest-major ignore in `.github/dependabot.yml` (A779, added when the Vitest 5
PR #1179 was closed), and must also check whether #766's stored Dependabot ignore of
`@vitest/browser-playwright` 5.x holds that package back, and clear it if so
(`docs/developers/workflow-guide.md` → Dependabot pull requests). It must also redo or drop every
patch in the root `package.json`'s `pnpm.patchedDependencies` (today the `@vitest/browser`
screenshot-name patch (guard `scripts/browser-screenshot-path.test.mjs`) and the
`@vitest/browser-playwright` frame patch,
[ci-and-gates.md](../developers/ci-and-gates.md#a-browser-command-left-by-a-run-stryker-stopped-fails-instead-of-acting-in-the-next-run)).
Stryker 10.1.0's [release notes](https://github.com/stryker-mutator/stryker-js/releases/tag/v10.1.0)
list “support vitest v5”; 10.1.1 republishes that release. A1302's qualification uses the installed
Vitest 4.1.12. It does not test Vitest 5, so this entry remains open.

See the owner's ignore-qualification decision below.

## The default browser floor rose, and no BROWSER floor is stated anywhere in the repo

Left open by #450.

Nothing
sets a `build.target` and there is no `browserslist`, so the SPAs take vite's default: on 8.3.0
`["chrome111","edge111","firefox114","safari16.4","ios16.4"]`, where 6.4.3 gave
`["es2020","edge88","firefox78","chrome87","safari14"]`. A `browserslist` field would not fix this
(measured against vite 8.3.0: it leaves the resolved target at the default, while
`build: { target: … }` sets it). Nothing is known to break, and the devices are bought new — but
the hardware track's own stated floors do NOT establish that, and one of them cuts the other way:
Screen Wake Lock's iOS Safari 16.4
(`docs/superpowers/specs/2026-09-08-handheld-app-store-and-kiosk-findings.md`) sits exactly ON
the new floor, and Web NFC's Chrome for Android 89
(`docs/superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md`) is twenty-two majors
BELOW the new chrome111. What is missing is anywhere that states a browser floor, so the next
bump moves it again silently.

## A dependency-optimizer receipt taken on vite 6 was not re-measured

The `optimizeDeps.include` lists in `apps/dashboard`, `apps/setup`, `apps/till` and `packages/ui`
still need a conclusive check on Vite 8. The bounded setup comparison passed the same nine
tests with and without its list, with no reload warning in either arm. That is inconclusive;
keep all four lists. Dashboard, till and UI remain unmeasured.
[Conditions and limits](../developers/testing-guide.md#the-setup-optimizer-comparison-on-vite-8-was-inconclusive).


## One esbuild copy older than ours stays in the tree: `drizzle-kit`'s own range holds it

`drizzle-kit`'s own range holds it at 0.25.12; since A107 a root `pnpm.overrides` entry moves
`@esbuild-kit/core-utils`' copy onto the
same 0.25.12. An install that re-resolves the lockfile still warns that the `@esbuild-kit`
packages are deprecated. Left behind by the esbuild upgrade (#439, 2026-09-19).

## Bundle: What package manifests declare: floors and the root engines line

1 entry, size S.

- **The root `package.json` says `"engines": { "node": ">=24" }` while `.nvmrc` says 26.**
  [Detail](dependencies.md#the-supported-node-version)

## Decisions and deliberate limits

### fontkit stays on 2.0.4, 15 November 2026

Dependabot's fontkit 3.0.0 bump (#3357) was closed. fontkit 3's unicode-properties 2.0.2 reads
`./data.trie` beside itself at load, so every esbuild-bundled Node program that includes it failed
with `ENOENT …/data.trie` (the relocated-bundle cases in `recovery-pdf-node.test.ts`, provisioning's
`cli-entry.test.ts`, `backup-verification-runtime.test.mjs`). PDFKit 0.20.2 still embeds fonts
through fontkit 2.0.4, and our PDFs rendered byte-identical on both. Taking 3 later needs
`data.trie` shipped beside each bundle, or unicode-properties resolved to its browser build, plus
pinned licence fallbacks for dfa and brotli at the versions that resolve then (dfa 2.0.0 and brotli
2.2.0 in #4861's run 46716389202).

On 2 December 2026 (A1777), PDFKit 0.21.0 was held at 0.20.2 for the same reason:
`npm view pdfkit@0.21.0 dependencies` lists `fontkit: '^3.0.0'` (0.20.2 lists `'^2.0.4'`), and
Dependabot's grouped PR #4861 failed its bundle builds with `No licence notices found for:
brotli@2.2.0, dfa@2.0.0` (run 46716389202, job test-server (12)). `.github/dependabot.yml` ignores
`pdfkit` `>=0.21.0` until fontkit 3 is taken. GitHub's Dependabot options reference marks `ignore`
as applying to security updates too, so no security-update pull request offers those versions either.

### fflate stays on 0.8.3, 14 December 2026

Dependabot's group #5973 moved fflate from 0.8.3 to 0.8.4; fflate was taken back out of it. In 0.8.4
the streaming `Zip`, which `apps/server/src/download-archive.ts` uses for the invoice customer-data
download and the tax-office month download, sets each entry's "data descriptor follows" flag (bit 3)
in its local header but clears it in the central directory, where 0.8.3 sets it in both: a one-entry
`ZipDeflate` archive read back flags `0x0008` in the local header and `0x0000` in the central
directory on 0.8.4, and `0x0008` in both on 0.8.3. On #5973's review, `zipdetails --exit-bitmask`
returned 4 for each streaming archive built on 0.8.4 and 0 for 0.8.3's, while Python's `zipfile`,
`unzip -t` and `bsdtar` read both. 0.8.4 also stops wiring an entry it refuses (a name over 65,535
bytes), so pushing to it throws `no stream handler` in place of the refusal; four
`download-archive.test.ts` cases failed that way (run 49172213152, job test-server (13)).
`.github/dependabot.yml` ignores fflate 0.8.4 only, so a later release is offered again. Taking one
needs `zipdetails --exit-bitmask` to exit 0 on a streaming archive built with it, and, if it still
leaves a refused entry unwired, a check for the `Zip` callback's error between adding an entry and
pushing to it, as tried and dropped on #5973.

### @napi-rs/canvas comes alone, and pdf.js's copy moves with it, 4 December 2026

Dependabot's canvas pull request #4961, and its grouped #4861 that also bumped canvas, moved the
manifests that named it but left `pdfjs-dist`'s own optional copy on the old version, so the
lockfile held two. pdf.js sets `globalThis.Path2D` from its copy, the tests draw on canvases from
ours, and the newer canvas refuses the other copy's shape: `Failed to execute 'fill' on
'CanvasRenderingContext2D': The provided value '[object Path2D]' is not a valid enum value of type
CanvasFillRule`. That error failed `render-pack.test.ts` and the server's invoice and recovery-pack
PDF tests on #4861 (run 46716389202, jobs test-light-b, test-server (7), test-server (22) and
test-server (23)) and on #4961 (run 47364226489, jobs test-light-b, test-server (5), test-server
(10), test-server (11) and test-server (16)). When a canvas pull request's
`pnpm-lock.yaml` holds two canvas versions, repair it on the Dependabot branch: point `pdfjs-dist`'s
`'@napi-rs/canvas'` entry at the new version, run `pnpm install --fix-lockfile`, then restore any
unrelated lines it changed (on #4961 it dropped two `@esbuild-kit` `deprecated:` lines), so the diff
touches only canvas entries. `.github/dependabot.yml` keeps it out of the weekly group so this repair
touches one pull request.

### Hono router security qualification, 1 November 2026

Hono 4.13.16 replaces 4.13.14 in all ten declaring manifests and the lockfile.
`apps/server/src/router-boundary.test.ts` sends real HTTPS requests through setup boot.
On 4.13.14, `/management-api/%0A`, `%0D`, `%E2%80%A8` and `%E2%80%A9` return a plain
404 without the request identifier, build header or `node.reset` refusal. A normal missing
path keeps all three. With 4.13.16, both the normal and encoded paths keep them.

The same file sends real HTTP requests through the till API. A clock read without a session
returns `401 session.required`; a signed-in read returns `200` and `state: "out"`.
Malformed clock POSTs return 404 with request identification, and the signed-in state stays
`out`. These requests did not demonstrate a protected action or data disclosure through the
router defect. This isolated till app selected TrieRouter and passed on both dependency
versions; it is a compatibility control. These requests do not establish safety for every route.

Read the 4.13.14, 4.13.15 and 4.13.16 release notes before repeating the upgrade.
The publisher's five advisory ranges end at 4.13.15 or exclude 4.13.16, making 4.13.16
their first patched release. The complete publisher advisory list was also checked on
1 November 2026. Two older publisher ranges omit their upper bounds; their normalized
GitHub entries bound them below 4.12.2 and 4.10.2 respectively. This is a dated review of
published ranges, not a guarantee about future advisories.

The production TypeScript scan of `apps/` and `packages/` found no imports of `hono/mount`,
`hono/validator`, `hono/css` or `hono/csrf`. The `.mount()` call in `boot.ts` invokes Waitron's
module contribution, not Hono's mount helper. This is source evidence about consumers;
those unused helper paths were not exercised in Waitron. The default router defect is the
one reproduced here.

| Source | Source words | What they establish |
| --- | --- | --- |
| [Router advisory](https://github.com/honojs/hono/security/advisories/GHSA-h7mg-cq63-vhpq) | “without any wildcard middleware” | Encoded line terminators can bypass wildcard middleware in affected releases through 4.13.15; 4.13.16 is patched. |
| [Mount advisory](https://github.com/honojs/hono/security/advisories/GHSA-4m76-xfj5-7975) | “remove the mount prefix” | Hono's forwarding helpers have a separate path-scoped middleware bypass, fixed in 4.13.16. |
| [Form advisory](https://github.com/honojs/hono/security/advisories/GHSA-4h7h-rv7c-7m2v) | “another legal parameter” | Extra multipart parameters can cause the form validator to see an empty object through 4.13.15. |
| [CSS advisory](https://github.com/honojs/hono/security/advisories/GHSA-3gg2-335m-rxc6) | “Interpolated string values are escaped one at a time” | A closing style tag split across values can escape the earlier protection through 4.13.15. |
| [CSRF advisory](https://github.com/honojs/hono/security/advisories/GHSA-46wx-v44x-9hh2) | “content type `text/ping`” | Hyperlink auditing can skip that middleware's origin check before 4.13.16. |
| [Older language advisory](https://github.com/advisories/GHSA-xh87-mx6m-69f3) | “>= 4.12.0, < 4.12.2” | The normalized range supplies the missing upper bound. |
| [Older CORS advisory](https://github.com/advisories/GHSA-m732-5p4w-x69g) | “>= 1.1.0, < 4.10.2” | The normalized range supplies the missing upper bound. |
| [4.13.16 release](https://github.com/honojs/hono/releases/tag/v4.13.16) | “This release includes fixes” | The release lists all five security fixes and the JWT signature/header tightening. |

**Vitest-family ignore qualification (owner, 2026-10-17).** Keep this open until Dependabot's next
Vitest-family pull request shows whether A779's ignore holds, then close it
(`docs/developers/workflow-guide.md` → Dependabot pull requests). #1179, opened before A779's ignore,
moved only `vitest`, so it answers neither.

**Left behind by the esbuild upgrade (#439, 2026-09-19).**

- **A bundler bump is checked by comparing the built bundles, by hand.** The test suites run against
  TypeScript source and cannot see a bundler change, and CI's `bundle-smoke` job would catch a
  bundle that no longer boots, not one whose contents quietly changed shape. The method: build,
  stash the outputs, bump, rebuild, `cmp` each pair, and account for every difference class. It does
  not survive a bundler REPLACEMENT; what replaced it for vite 8 is below.

**Left behind by the vite 8 upgrade (#450, 2026-09-19).** `apps/dashboard`, `apps/setup`,
`apps/till` and `packages/ui` moved to vite 8, which swaps the bundler and the transformer (Rolldown
and Oxc for Rollup and esbuild). What replaced the byte comparison: build both, then run the
SHIPPED bundles and compare what they produce.

**Left behind by the AEAT XML parser upgrade (fast-xml-parser 4 -> 5, 2026-09-20).** Version 5 no
longer decodes numeric character references: `&#38;` and the references for the other four
XML-reserved characters arrive as their own source text, and a reference to a character XML 1.0
forbids is removed entirely. Named forms (`&amp;` and the rest) still decode, and `escape.ts` writes
nothing but named forms. The upgrade shipped WITHOUT compensating for it, on this argument: every
parsed AEAT value that is matched against one of ours is a value WE minted and AEAT echoed —
`RefExterna` (a UUID), `NumSerieFactura` (emitted only from `NUMSERIE_PATTERN`'s charset) and
`Huella` (hex) — and none of those characters is ever entity-encoded. **The limit of that receipt:
nothing validates a value on the way back IN** — `NUMSERIE_PATTERN` runs only on the outgoing
record — so it is an assumption about AEAT's serialiser, not an invariant this code enforces. If it
is ever in doubt, validating the parsed values on arrival is the cheap fix. `htmlEntities: true` was
tried and reverted: it decodes 35 named entities XML does not define and turns `&nbsp;` and `&#160;`
into U+00A0 where 4.5.7 gave U+0020. Exact XML semantics would need version 5's `entityDecoder`
hook, which is bespoke code on a fiscal path and a decision rather than a bump.

- **One esbuild copy older than ours stays in the tree: `drizzle-kit`'s own range holds it.**
  [Detail](dependencies.md#one-esbuild-copy-older-than-ours-stays-in-the-tree-drizzle-kits-own-range-holds-it)

## The supported Node version

- **The root `package.json` says `"engines": { "node": ">=24" }` while `.nvmrc` says 26.** One
  line either way; it needs an owner call on whether Node 24 is still supported.
  Left behind by the Node types upgrade (#441, 2026-09-19).

# Shared controls

Use `@waitron/ui-core` for shared controls and `@waitron/ui-core/email` for email wording and layout.
The email functions return content for your application to send.
It includes the button, icon button, input, textarea, card, icon, spinner, status dot,
status badge (`wt-lozenge`), banner, disclosure, form actions, error summary, dialogs,
placeholder and selection bar.
You can also use its theme tokens, tick box drawing, field and danger panel styles and keyboard helpers.
Keep authentication and validation in your application.

For a short list of facts, import `detailRow` and `detailListStyles` from `@waitron/ui-core/detail-list`.
Add the styles to your component and render each `detailRow(label, value)` inside `<dl class="details">`.

Use `wt-delete-dialog` to ask before something is deleted. Set `copy` for every word it shows and
`impact` for what the deletion does (`DeleteImpact` is exported here), then set `open`. Listen for
`wt-delete-confirm` and `wt-close`.

Use `wt-selecting-header` with `layout="dashboard"` above a list whose rows can be ticked. Give it one
action: several fold under a More button only where `wt-row-actions` is registered, and that menu is
in `packages/ui`. Load the menu before the bar is drawn: one loaded later appears only at the bar's
next update. Listen for `wt-selecting-all`, `wt-selecting-action` and `wt-selecting-cancel`.

Use `formatRecentMinute` to show when a restaurant last reported in. Pass the instant,
the reader's locale and the restaurant's time zone in the `timeZone` option.

`@waitron/ui-core/theme` is the theme derivation; it takes Waitron's values as an argument.
`@waitron/ui-core/theme/waitron` exports those values, read from the token files.
`@waitron/ui-core/decimal-input` writes and reads decimals with a locale's decimal mark, without loading
any component, so server code can use it.

The package is private. Registry publication is a separate release step; this
checkout builds and tests a local tarball without publishing it.

## Use a control

Import only the controls you need and apply the theme to your application root:

```ts
import "@waitron/ui-core/components/wt-input";
import { applyTokens } from "@waitron/ui-core/tokens";

applyTokens(document.querySelector<HTMLElement>("#app")!);
```

The root export registers all included controls. Lit 3 is a peer dependency;
install it in the consuming application. Packaged exports contain JavaScript and
TypeScript declarations. Theme CSS is compiled into `applyTokens`; no Vite plugin
or Waitron source alias is needed. Raw token CSS is also exported at
`@waitron/ui-core/tokens/colors.css` and `@waitron/ui-core/tokens/structure.css`.

The controls use shadow DOM and are not native form-associated elements. Listen
for `wt-change` and the action button's click; bind `submitOnEnter` at the form
boundary. Give inputs a semantic name, an autocomplete purpose and visible labels.
Use field `error` properties, `wt-form-actions`'s `error` property and
`focusFirstInvalid` for validation, as Waitron's `docs/developers/design-system.md`
→ Forms describes.

## Develop and verify

Waitron's existing `@waitron/ui` imports re-export these implementations, including
its existing component paths. Workspace imports resolve source, while `pnpm pack`
runs the build and switches the packed manifest to built exports.

```sh
pnpm --filter @waitron/ui-core test
pnpm --filter @waitron/ui-core test:package
```

Some tests of the dialog, modal, failed-read notice and window layers use parts only `packages/ui`
has, and stay there under the same file names. The selection bar's tests use a stand-in for its menu;
`packages/ui/src/components/wt-selecting-header.menu.test.ts` uses the menu itself. A pull request
that changes only this package does not run them, so run `pnpm --filter @waitron/ui test` too.

The package test exercises both the workspace tarball and a separately staged
`@waitron-io/ui-core@0.2.0` artifact. It installs each tarball and Lit into a temporary directory,
checks declarations, builds the consumer without workspace aliases and opens it in
Chromium. It checks keyboard submission, password reveal, accessible errors,
themes, isolated component imports and a missing-file negative control. CI runs
this proof alongside both UI packages' coverage; nightly mutation tests cover both.

The tarball carries the repository's existing `LICENSE` and `LICENSE-GRANTS.md`
under `dist/`. This extraction does not change their terms.

Waitron publishes a private `@waitron-io/ui-core@0.2.<workflow run number>` release after a main push changes this package. The [release guide](../../docs/developers/shared-ui-preparation.md) explains the checks and local inspection. The source package keeps its workspace version; Cloud owns dependency updates and portal qualification.

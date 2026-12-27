# Test phone font

`phone-noto-sans.ttf` is a subset of Noto Sans that the ui tests load for their phone-width checks;
it sits inside the package so Stryker's copy of the package can reach it. `OFL.txt` is its notice,
copied from `deploy/third-party/noto-sans/OFL.txt`. Its size, checksum and build command are in
[the Noto Sans README](../../../../deploy/third-party/noto-sans/README.md#ui-test-phone-subset).
`packages/ui-core/test/fonts` holds a copy of both files: copy them again after a rebuild.

The offline theme check uses a copy of `apps/customer-menu/src/assets/menu-noto-sans.woff2`
in this folder so it can load a real WOFF2 file in Stryker's copy of the package.

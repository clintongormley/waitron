# Test phone font

`phone-noto-sans.ttf` is a subset of Noto Sans that the ui tests load for their phone-width checks;
it sits inside the package so Stryker's copy of the package can reach it. `OFL.txt` is its notice,
copied from `deploy/third-party/noto-sans/OFL.txt`. Its size, checksum and build command are in
[the Noto Sans README](../../../../deploy/third-party/noto-sans/README.md#ui-test-phone-subset).

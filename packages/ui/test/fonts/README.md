# Test phone font

`phone-noto-sans.ttf` is a subset of `apps/server/src/assets/invoice-noto-sans.ttf` (variable Noto
Sans, both axes kept), so the ui tests' copy stays inside the package Stryker copies. `OFL.txt` is
the font's notice, copied from `deploy/third-party/noto-sans/OFL.txt`. Built with:

```sh
uv run --no-project --python 3.13 --with fonttools==4.61.1 \
  pyftsubset apps/server/src/assets/invoice-noto-sans.ttf \
  --unicodes=U+0000-017F,U+2000-206F,U+20AC,U+2190-21FF,U+2212,U+22EE,U+2500-257F,U+25A0-25FF \
  --layout-features='*' --name-IDs='*' --name-languages='*' --notdef-outline \
  --output-file=packages/ui/test/fonts/phone-noto-sans.ttf
```

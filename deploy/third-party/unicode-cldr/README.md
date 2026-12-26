# Unicode CLDR locale data

The recipient-country translations for Galician and Basque come from Unicode CLDR JSON at commit `7d2b9cb11cec08f4d333ad73209deb3df0711c3b`. They keep invoice country names in those languages when the browser has no matching DisplayNames data.

Sources: `cldr-json/cldr-localenames-full/main/gl/territories.json` and `cldr-json/cldr-localenames-full/main/eu/territories.json` in [unicode-org/cldr-json](https://github.com/unicode-org/cldr-json/tree/7d2b9cb11cec08f4d333ad73209deb3df0711c3b). The committed tables retain only the postal-country choices. The accompanying `LICENSE` is the upstream Unicode License V3. This directory ships in `/app/third-party/unicode-cldr/` through the existing Dockerfile copy.

## Galician formatting in browsers

The shared date, relative-time, duration and number fallbacks use the following Galician data
from [Unicode CLDR JSON at commit a4b67247b446fd51b475991017a2481911210c60](https://github.com/unicode-org/cldr-json/tree/a4b67247b446fd51b475991017a2481911210c60/cldr-json).

- `cldr-json/cldr-dates-full/main/gl/ca-gregorian.json` supplies the month and weekday names, date
  formats and interval patterns.
- `cldr-json/cldr-dates-full/main/gl/dateFields.json` supplies the relative day words and past and
  future phrases.
- `cldr-json/cldr-units-full/main/gl/units.json` supplies the long duration unit forms checked
  against the Spanish runtime patterns.
- `cldr-json/cldr-misc-full/main/gl/listPatterns.json` supplies the conjunction for a duration
  with two units.
- `cldr-json/cldr-numbers-full/main/gl/numbers.json` supplies the decimal and grouping symbols
  and minimum grouping digits.

## Galician language names

[Galician language names](https://github.com/unicode-org/cldr-json/blob/a4b67247b446fd51b475991017a2481911210c60/cldr-json/cldr-localenames-full/main/gl/languages.json)
supply the two- and three-letter language labels in the Spain pack, including “francés” for
French. The pack keeps its own names for Spain’s official languages. The list omits
`und`, `mul` and `zxx`, which Waitron excludes from the language picker.

## Basque formatting in browsers

The Basque screen preview uses Unicode CLDR 49 data from Node’s ICU through
`Intl.DateTimeFormat`, `Intl.RelativeTimeFormat`, `Intl.ListFormat` and `Intl.NumberFormat`.
The fallback keeps the month and weekday names, date and interval patterns, long time zone
names for Madrid and the Canary Islands, relative times, duration units, list joiners and number
symbols. See the [Unicode CLDR Basque data](https://github.com/unicode-org/cldr/blob/release-49/common/main/eu.xml).

## Basque language names

The Spain pack uses [Basque language names from CLDR 49](https://github.com/unicode-org/cldr/blob/release-49/common/main/eu.xml)
through Node’s `Intl.DisplayNames` for two- and three-letter codes in the picker, including
“katalana” for Catalan. The pack supplies the short name “valentziera” for Valencian.

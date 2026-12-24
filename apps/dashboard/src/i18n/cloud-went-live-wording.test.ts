import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale, t } from "./t.js";

const opening = currentLocale();
afterEach(() => setLocale(opening));

it.each([
  ["en", "This restaurant now sells on another box. Cloud access for this box has ended."],
  [
    "es",
    "Este restaurante ya vende en otro servidor. El acceso a Cloud de este servidor ha terminado.",
  ],
  [
    "ca-ES",
    "Aquest restaurant ja ven en un altre servidor. S’ha acabat l’accés a Cloud d’aquest servidor.",
  ],
  [
    "ca-ES-valencia",
    "Este restaurant ja ven en un altre servidor. S’ha acabat l’accés a Cloud d’este servidor.",
  ],
  ["gl-ES", "Este restaurante xa vende noutro servidor. Rematou o acceso deste servidor a Cloud."],
])(
  "says in %s that the restaurant sells on another box and this one lost Cloud",
  (locale, words) => {
    setLocale(locale);
    expect(t("cloud.went_live")).toBe(words);
  },
);

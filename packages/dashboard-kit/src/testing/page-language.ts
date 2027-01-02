import { beforeEach } from "vitest";
import { currentLocale, subscribeLocale } from "../i18n.js";

// Standalone screens have no dashboard shell to keep the page language in sync.
beforeEach(() => {
  const page = document.documentElement;
  const previous = page.lang;
  const sync = () => {
    page.lang = currentLocale();
  };
  sync();
  const unsubscribe = subscribeLocale(sync);
  return () => {
    unsubscribe();
    page.lang = previous;
  };
});

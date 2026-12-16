import type { LitElement } from "lit";
import { FirstListRead as SharedFirstListRead } from "@waitron/ui/src/first-list-read.js";
import { currentLocale } from "../i18n/t.js";

export class FirstListRead extends SharedFirstListRead {
  constructor(host: LitElement, pending: () => boolean, options?: { reflectWaiting: boolean }) {
    super(host, pending, { ...options, locale: currentLocale });
  }
}

// A stand-in for api.i18n: answers from the given messages (the English key
// when a message is missing), fills `{name}` placeholders as core does, and
// records every key the extension asked for.

import type { SafelightAPI } from "../../src/safelight.d.ts";

type Values = Readonly<Record<string, string | number>>;

const fill = (text: string, values?: Values): string =>
  text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));

export function fakeI18n({ language = "en", messages = {} as Record<string, string> } = {}): { i18n: SafelightAPI["i18n"]; asked: Set<string> } {
  const asked = new Set<string>();
  const t = (key: string, values?: Values): string => {
    asked.add(key);
    return fill(messages[key] ?? key, values);
  };
  return {
    asked,
    i18n: { t, useT: () => t, language: () => language, useLanguage: () => language, onChange: () => () => undefined },
  };
}

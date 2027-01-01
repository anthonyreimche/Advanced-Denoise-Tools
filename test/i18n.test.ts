// Advanced Denoise in the interface's language (Safelight 3.2.11, #326). Its
// text is keyed by the English: the Detail-panel controls read it through
// api.i18n, and what it registers (Preferences ▸ Advanced Denoise) Safelight
// translates under the same keys. Every locale file translates every key the
// extension shows. Undo's step names stay English: they are saved with the edit.
// Run: npm test

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { DenoiseControls } from "../src/controls.ts";
import { activate } from "../src/index.ts";
import { ALGO_CODE, ALGO_KEY, STAGE_ID } from "../src/methods.ts";
import { FROM_SOURCE_KEY } from "../src/source-read.ts";
import { initRuntime } from "../src/runtime.ts";
import type { SafelightAPI, SettingsContribution } from "../src/safelight.d.ts";
import { fakeI18n } from "./support/i18n.ts";

interface Node {
  type: unknown;
  props: Record<string, unknown>;
  children: unknown[];
}

interface Manifest {
  name: string;
  minAppVersion: string;
  languages: { available: string[] };
}

const LOCALES = new URL("../locales/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("../safelight.json", import.meta.url), "utf8")) as Manifest;
const locale = (code: string): Record<string, string> => JSON.parse(readFileSync(new URL(`${code}.json`, LOCALES), "utf8"));
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && "type" in value && "children" in value;
const walk = (value: unknown): Node[] => (Array.isArray(value) ? value.flatMap(walk) : isNode(value) ? [value, ...value.children.flatMap(walk)] : []);

const Section = () => null;
const Stack = () => null;
const Slider = () => null;
const SegmentedControl = () => null;
const Button = () => null;
const METHODS = ["wavelet", "bilateral", "nlm"] as const;

function mount(method: (typeof METHODS)[number], fake: ReturnType<typeof fakeI18n>) {
  const commits: string[] = [];
  const state = {
    paramBag: { [`${STAGE_ID}.${ALGO_KEY}`]: ALGO_CODE[method], [`${STAGE_ID}.lumAmt`]: 50, [FROM_SOURCE_KEY]: 1 },
    setDynParam: () => undefined,
    commitEdit: (label: string) => void commits.push(label),
    setSharpenViz: () => undefined,
  };
  const host = {
    react: {
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): Node => ({ type, props: props ?? {}, children }),
      useState: (init: () => unknown) => [init(), () => undefined],
      useEffect: () => undefined,
    },
    settings: { get: () => method, onChange: () => () => undefined },
    i18n: fake.i18n,
    components: { Slider },
    ui: { Button, Section, Stack, SegmentedControl },
    stores: { useDevelopStore: <T,>(select: (s: typeof state) => T) => select(state) },
  } as unknown as SafelightAPI;
  initRuntime(host);
  return { tree: walk(DenoiseControls()), commits };
}

function registeredSettings(): SettingsContribution[] {
  const sections: SettingsContribution[] = [];
  const host = {
    react: {},
    settings: { get: () => "wavelet", set: () => undefined, onChange: () => () => undefined },
    stores: {
      useDevelopStore: {
        getState: () => ({ photoId: null, paramBag: {}, history: [], historyIndex: -1 }),
        subscribe: () => () => undefined,
      },
    },
    i18n: fakeI18n().i18n,
    registerSettings: (c: SettingsContribution) => void sections.push(c),
    registerProcessingStage: () => undefined,
    registerSlot: () => undefined,
    unregisterSlot: () => undefined,
  } as unknown as SafelightAPI;
  activate(host);
  return sections;
}

/** Every key Advanced Denoise shows: its name, its Preferences section, and
 *  what the controls ask for under each method. */
function shownKeys(): Set<string> {
  const keys = new Set<string>([manifest.name]);
  for (const s of registeredSettings()) {
    if (s.title) keys.add(s.title);
    for (const f of s.fields) {
      keys.add(f.label);
      if (f.hint) keys.add(f.hint);
      if (f.type === "select") for (const o of f.options) keys.add(o.label);
    }
  }
  const fake = fakeI18n();
  for (const method of METHODS) mount(method, fake);
  for (const k of fake.asked) keys.add(k);
  return keys;
}

describe("Advanced Denoise in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    assert.deepEqual([...manifest.languages.available].sort(), files);
    assert.equal(manifest.minAppVersion, "3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", () => {
    const keys = [...shownKeys()].sort();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      assert.deepEqual(keys.filter((k) => !(k in table)), [], `${code} is missing`);
      assert.deepEqual(Object.keys(table).filter((k) => !keys.includes(k)), [], `${code} has unused`);
      for (const k of keys) assert.deepEqual(placeholders(table[k]), placeholders(k), `${code} ${k}`);
    }
  });

  it("labels the controls in the language in use, and keeps Undo's step names in English", () => {
    const fr = locale("fr");
    const { tree, commits } = mount("wavelet", fakeI18n({ language: "fr", messages: fr }));
    assert.equal(tree.find((n) => n.type === Section)?.props.title, fr["Noise Reduction"]);
    const sliders = tree.filter((n) => n.type === Slider);
    assert.ok(sliders.some((n) => n.props.label === fr.Luminance));
    assert.ok(!sliders.some((n) => n.props.label === "Colour"), "Colour is translated");
    const options = tree.find((n) => n.type === SegmentedControl)?.props.options as { label: string; title: string }[];
    assert.equal(options[0].label, fr.Wavelet);
    assert.equal(options[1].title, fr["Bilateral: fast edge-aware smoothing, good for heavy colour noise"]);
    (sliders[0].props.onCommit as () => void)();
    assert.deepEqual(commits, ["Noise Reduction Luminance"]);
  });

  // The method buttons share the rail's width in three; a label with a space or
  // hyphen wraps there, and one longer than "Bilateral" overflows its third.
  it("labels the method buttons so none wraps in a narrow rail, in every language", () => {
    for (const code of manifest.languages.available) {
      const { tree } = mount("wavelet", fakeI18n({ language: code, messages: locale(code) }));
      const options = tree.find((n) => n.type === SegmentedControl)?.props.options as { label: string }[];
      for (const o of options) {
        assert.ok(!/[\s-]/.test(o.label), `${code} ${o.label}`);
        assert.ok(o.label.length <= "Bilateral".length, `${code} ${o.label}`);
      }
    }
  });
});

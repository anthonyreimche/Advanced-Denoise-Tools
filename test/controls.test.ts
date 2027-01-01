// The Detail-panel controls over a stand-in host: the header is the ui kit's
// Section, the slider rows write the param bag by qualified key, and nothing is
// styled with raw CSS variables.
// Run: npm test

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DenoiseControls } from "../src/controls.ts";
import { ALGO_CODE, ALGO_KEY, STAGE_ID } from "../src/methods.ts";
import { FROM_SOURCE_KEY } from "../src/source-read.ts";
import { initRuntime } from "../src/runtime.ts";
import type { SafelightAPI } from "../src/safelight.d.ts";
import { fakeI18n } from "./support/i18n.ts";

interface Node {
  type: unknown;
  props: Record<string, unknown>;
  children: unknown[];
}

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && "type" in value && "children" in value;
const walk = (value: unknown): Node[] => (Array.isArray(value) ? value.flatMap(walk) : isNode(value) ? [value, ...value.children.flatMap(walk)] : []);

const Section = () => null;
const Stack = () => null;
const Slider = () => null;
const SegmentedControl = () => null;
const Button = () => null;
const ALGO = `${STAGE_ID}.${ALGO_KEY}`;

function mount(method: string, bag: Record<string, unknown> = { [`${STAGE_ID}.strength`]: 0.4 }) {
  const calls: string[] = [];
  const details: (string | undefined)[] = [];
  const state = {
    paramBag: bag,
    setDynParam: (key: string, value: unknown) => void calls.push(`set ${key}=${String(value)}`),
    commitEdit: (label: string, options?: { detail?: string }) => {
      calls.push(`commit ${label}`);
      details.push(options?.detail);
    },
    setSharpenViz: (mode: number) => void calls.push(`viz ${mode}`),
  };
  const host = {
    react: {
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): Node => ({ type, props: props ?? {}, children }),
      useState: (init: () => unknown) => [init(), () => undefined],
      useEffect: () => undefined,
    },
    settings: { get: () => method, onChange: () => () => undefined },
    i18n: fakeI18n().i18n,
    components: { Slider },
    ui: { Button, Section, Stack, SegmentedControl },
    stores: { useDevelopStore: <T,>(select: (s: typeof state) => T) => select(state) },
  } as unknown as SafelightAPI;
  initRuntime(host);
  return { tree: walk(DenoiseControls()), calls, details };
}

describe("DenoiseControls", () => {
  it("heads the knobs with the ui kit's Section", () => {
    const { tree } = mount("wavelet");
    const section = tree.find((n) => n.type === Section);
    assert.equal(section?.props.title, "Noise Reduction");
    assert.ok(tree.some((n) => n.type === Slider));
  });

  it("spaces the knobs with the ui kit's Stack, 2px apart", () => {
    const { tree } = mount("wavelet");
    const stack = tree.find((n) => n.type === Stack);
    assert.equal(stack?.props.gap, 2);
  });

  it("styles nothing with raw CSS variables", () => {
    const { tree } = mount("wavelet");
    assert.ok(!tree.some((n) => JSON.stringify(n.props.style ?? {}).includes("var(--")));
  });

  it("names history steps as the core Detail panel does, panel title then control", () => {
    const { tree, calls } = mount("wavelet", { [ALGO]: ALGO_CODE.wavelet });
    const luminance = tree.find((n) => n.type === Slider && n.props.label === "Luminance");
    (luminance?.props.onCommit as () => void)();
    assert.deepEqual(calls, ["commit Noise Reduction Luminance"]);
  });

  // The method buttons share the rail's width in three; a label with a space or
  // hyphen wraps there, and one longer than "Bilateral" overflows its third.
  it("labels the method buttons so none wraps in a narrow rail", () => {
    const { tree } = mount("wavelet");
    const options = tree.find((n) => n.type === SegmentedControl)?.props.options as { label: string; title: string }[];
    for (const o of options) {
      assert.ok(!/[s-]/.test(o.label), o.label);
      assert.ok(o.label.length <= "Bilateral".length, o.label);
      assert.ok(o.title.length > o.label.length, `${o.label} has a tooltip naming it in full`);
    }
  });

  it("writes a knob by its qualified key and commits it", () => {
    const { tree, calls } = mount("wavelet", { [ALGO]: ALGO_CODE.wavelet });
    const first = tree.find((n) => n.type === Slider);
    (first?.props.onChange as (v: number) => void)(0.7);
    (first?.props.onCommit as () => void)();
    assert.ok(calls[0].startsWith(`set ${STAGE_ID}.`) && calls[0].endsWith("=0.7"), calls[0]);
    assert.match(calls[1], /^commit Noise Reduction /);
  });

  it("says the method and the value a knob commit set, since it may have stamped the method too", () => {
    const { tree, calls, details } = mount("nlm", {});
    const strength = tree.find((n) => n.type === Slider && n.props.label === "Strength");
    (strength?.props.onChange as (v: number) => void)(30);
    (strength?.props.onCommit as () => void)();
    assert.equal(calls.length, 3);
    assert.equal(details[0], "NLM · Strength 50");
  });

  it("shows a value snapped to its step, as the core sliders do", () => {
    const { tree } = mount("bilateral", { [`${STAGE_ID}.radius`]: 1.55 });
    const radius = tree.find((n) => n.type === Slider && n.props.label === "Radius");
    assert.equal(radius?.props.value, 1.6);
  });

  it("shows the method the photo stores, not the Preference's", () => {
    const { tree } = mount("wavelet", { [ALGO]: ALGO_CODE.nlm });
    const labels = tree.filter((n) => n.type === Slider).map((n) => n.props.label);
    assert.deepEqual(labels, ["Luminance", "Colour", "Strength", "Quality"]);
    assert.equal(tree.find((n) => n.type === SegmentedControl)?.props.value, "nlm");
  });

  it("falls back to the Preference's method for a photo that stores none", () => {
    const { tree } = mount("bilateral", {});
    assert.equal(tree.find((n) => n.type === SegmentedControl)?.props.value, "bilateral");
  });

  it("stamps the method on a photo's first denoise edit", () => {
    const { tree, calls } = mount("nlm", {});
    const first = tree.find((n) => n.type === Slider);
    (first?.props.onChange as (v: number) => void)(30);
    assert.ok(calls.includes(`set ${ALGO}=${ALGO_CODE.nlm}`), calls.join(" | "));
  });

  it("leaves a stored method alone on later edits", () => {
    const { tree, calls } = mount("nlm", { [ALGO]: ALGO_CODE.wavelet });
    const first = tree.find((n) => n.type === Slider);
    (first?.props.onChange as (v: number) => void)(30);
    assert.ok(!calls.some((c) => c.startsWith(`set ${ALGO}=`)), calls.join(" | "));
  });

  it("switches the photo's method from the panel and commits it", () => {
    const { tree, calls } = mount("wavelet", {});
    const picker = tree.find((n) => n.type === SegmentedControl);
    (picker?.props.onChange as (v: string) => void)("bilateral");
    assert.deepEqual(calls, [`set ${ALGO}=${ALGO_CODE.bilateral}`, "commit Noise Reduction Method"]);
  });

  it("adds no history step for the method the photo already has", () => {
    const { tree, calls } = mount("wavelet", { [ALGO]: ALGO_CODE.nlm });
    const picker = tree.find((n) => n.type === SegmentedControl);
    (picker?.props.onChange as (v: string) => void)("nlm");
    assert.deepEqual(calls, []);
  });

  // Only an edit that had another tool ahead of the noise reduction before
  // 1.4.0 holds the value (source-read.ts), and only while it denoises does
  // the update change anything.
  it("offers the update on a photo that keeps the older reading, and on no other", () => {
    const offered = (bag: Record<string, unknown>) => mount("wavelet", bag).tree.some((n) => n.type === Button);
    const LUMINANCE = `${STAGE_ID}.lumAmt`;
    assert.equal(offered({ [LUMINANCE]: 50, [FROM_SOURCE_KEY]: 1 }), true);
    assert.equal(offered({ [LUMINANCE]: 50, [FROM_SOURCE_KEY]: 0 }), false);
    assert.equal(offered({ [LUMINANCE]: 50 }), false);
    assert.equal(offered({ [LUMINANCE]: 0, [FROM_SOURCE_KEY]: 1 }), false);
  });
});

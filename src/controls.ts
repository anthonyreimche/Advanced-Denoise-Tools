// Denoise controls rendered INSIDE the core Detail panel (the "develop-detail"
// slot). Shows the knobs of the open photo's method; sliders write the develop
// param bag by qualified key, which feeds the GPU stage. The slot itself is only
// registered while a method is active (see index.ts applyMethod), so when "off"
// this component isn't mounted at all and the panel shows its built-in NR sliders.

import { h, api } from "./runtime";
import type { DevelopState } from "./safelight";
import { ALGO_CODE, ALGO_KEY, METHOD_LABELS, STAGE_ID, controlsFor, methodFromCode, normalizeMethod, type Method, type Knob } from "./methods";
import { updateNoiseReduction } from "./photo-read";
import { FROM_SOURCE_KEY, denoises } from "./source-read";

type ActiveMethod = Exclude<Method, "off">;

const METHOD_OPTIONS: { value: ActiveMethod; label: string; title: string }[] = [
  { value: "wavelet", label: METHOD_LABELS.wavelet, title: "Wavelet (à trous): removes noise at five scales and keeps the detail that stands above it" },
  { value: "bilateral", label: METHOD_LABELS.bilateral, title: "Bilateral: fast edge-aware smoothing, good for heavy colour noise" },
  { value: "nlm", label: METHOD_LABELS.nlm, title: "Non-local means: patch matching for the finest grain; the slowest" },
];

// History steps read "<panel title> <control>", as the core Detail panel's do.
const TITLE = "Noise Reduction";

const ALGO_QK = `${STAGE_ID}.${ALGO_KEY}`;

// Core's Slider prints its value as given and snaps only what it writes, so a
// stored value off the step (a preset, an import, float drift) is snapped for
// display the way the Slider snaps, as Detail's own sliders do. Not clamped:
// core flags out-of-range values.
function snapTo(v: number, step: number, min: number): number {
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number((Math.round((v - min) / step) * step + min).toFixed(decimals));
}

export function DenoiseControls() {
  const react = api().react;
  const useDevelopStore = api().stores.useDevelopStore;
  const { Slider } = api().components;
  const { Button, Section, Stack, SegmentedControl } = api().ui;
  const t = api().i18n.useT();

  const [preferred, setPreferred] = react.useState<Method>(() => normalizeMethod(api().settings.get<unknown>("method", "off")));
  react.useEffect(() => {
    return api().settings.onChange((key: string, value: unknown) => {
      if (key === "method") setPreferred(normalizeMethod(value));
    });
  }, []);

  const paramBag = useDevelopStore((s: DevelopState) => s.paramBag);
  const setDynParam = useDevelopStore((s: DevelopState) => s.setDynParam);
  const commitEdit = useDevelopStore((s: DevelopState) => s.commitEdit);
  // Alt/Ctrl-drag preview: the same luminance/chroma view the built-in NR sliders show.
  const setSharpenViz = useDevelopStore((s: DevelopState) => s.setSharpenViz);

  // Defensive: the slot is unregistered when "off", but guard the transient
  // frame during a Preference switch.
  if (preferred === "off") return null;
  const stored = methodFromCode(paramBag[ALGO_QK]);
  const method = stored ?? preferred;
  const knobs = controlsFor(method);

  const row = (knob: Knob) => {
    const qk = `${STAGE_ID}.${knob.key}`;
    const raw = paramBag[qk];
    const value = typeof raw === "number" ? raw : knob.default;
    const viz = knob.viz;
    return h(Slider, {
      key: knob.key,
      label: t(knob.label),
      value: snapTo(value, knob.step, knob.min),
      min: knob.min,
      max: knob.max,
      step: knob.step,
      defaultValue: knob.default,
      onChange: (v: number) => {
        // The photo keeps the method it was first denoised with, whatever the
        // Preference says later.
        if (!stored) setDynParam(ALGO_QK, ALGO_CODE[method]);
        setDynParam(qk, v);
      },
      onCommit: () => commitEdit(`${TITLE} ${knob.label}`, { detail: `${METHOD_LABELS[method]} · ${knob.label} ${snapTo(value, knob.step, knob.min)}` }),
      onModifierPreview: viz ? (active: boolean) => setSharpenViz(active ? viz : 0) : undefined,
    });
  };

  const picker = h(SegmentedControl, {
    key: "method",
    size: "sm",
    value: method,
    options: METHOD_OPTIONS.map((o) => ({ value: o.value, label: t(o.label), title: t(o.title) })),
    onChange: (v: string) => {
      const next = normalizeMethod(v);
      if (next === "off" || (next === method && stored)) return;
      setDynParam(ALGO_QK, ALGO_CODE[next]);
      void commitEdit(`${TITLE} Method`);
    },
  });

  const update =
    paramBag[FROM_SOURCE_KEY] === 1 && denoises(paramBag)
      ? h(
          Button,
          {
            key: "update",
            variant: "ghost",
            size: "sm",
            full: true,
            onClick: () => void updateNoiseReduction(),
            title: t(
              "This photo's noise reduction is worked out from the photo before tools such as Lens Correction, Flat Field & Dark Frame or RAW Denoise, as before version 1.4.0, so it undoes part of what they did. Update it to keep all of their work. Its look can change. Undo puts it back.",
            ),
          },
          t("Update noise reduction"),
        )
      : null;

  return h(Section, { title: t(TITLE) }, h(Stack, { gap: 2 }, picker, ...knobs.map(row), update));
}

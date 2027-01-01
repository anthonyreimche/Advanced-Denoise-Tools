// Which photos keep the noise reduction made from the plain source. Until
// 1.4.0 it was always made from there, so as it was turned up it put back what
// the tools ahead of it had changed: a lens's vignetting, a flat field,
// another denoiser's work. Since then it is made from the photo as they leave
// it. An edit that had such a tool at work with it before keeps the older
// reading, and so its look, until its owner updates it. The answer comes from
// the photo's history, so undo, a paste or a preset can't lose it, and it is
// stored with the edit (FROM_SOURCE_KEY) for Safelight on another computer.

import type { EditSnapshot } from "./safelight";
import { FROM_SOURCE, KNOBS, STAGE_ID } from "./methods";

/** The stored value: 1 on a photo that keeps the older reading, else 0. */
export const FROM_SOURCE_KEY = `${STAGE_ID}.${FROM_SOURCE}`;

/** The history step the panel's update makes. */
export const UPDATE_LABEL = "Noise Reduction Update";

/** The label Reset all edits gives its step. */
const RESET_LABEL = "Reset";

/** What a photo's history can't say by itself. */
export interface PhotoFacts {
  /** When this computer first ran a version with the newer reading, in ms. */
  since: number;
  /** The label Update processing gives its step. */
  updateProcessing: string;
  raw: boolean;
  /** A stage value's default, for a photo that stores none. */
  defaultOf(qualifiedKey: string): unknown;
}

/** The tools that could run ahead of the noise reduction before 1.4.0, by the
 *  value that turns each on. Only edits from then are judged by it, so a tool
 *  made since needs no line here. */
const TOOLS_AHEAD: readonly string[] = [
  "com.safelight.lens-correction.ca.tcaModel",
  "com.safelight.lens-correction.ca.caManual",
  "com.safelight.lens-correction.vignette-light.vigK1",
  "com.safelight.lens-correction.vignette-light.vigK2",
  "com.safelight.lens-correction.vignette-light.vigK3",
  "com.safelight.lens-correction.vignette-light.vigManual",
  "flat-field-dark-frame.correct.darkOn",
  "flat-field-dark-frame.correct.flatOn",
  "raw-denoise.params.on",
  "retinex.msr.on",
  "moire-reduction.reduce.amount",
  "moire-reduction.reduce.luminance",
  "skin-tone-brush.smooth.maskOn",
  "wnr.luma.enabled",
  "wnr.median.medianDraws",
  "astrophotography.stars.amount",
  "astrophotography.glow.amount",
  "astrophotography.glow.neutral",
  "film-negative.invert.stock",
];

/** Capture Sharpening: on by default, and only for a RAW. */
const RAW_TOOL_AHEAD = "capture-sharpening.sharpen.on";

type Bag = Readonly<Record<string, unknown>>;

const isOn = (value: unknown): boolean => value === true || (typeof value === "number" && value !== 0);

/** Whether a photo's settings have the noise reduction change it. */
export const denoises = (bag: Bag): boolean =>
  [KNOBS.lumAmt, KNOBS.colAmt].some((knob) => isOn(bag[`${STAGE_ID}.${knob.key}`]));

function toolAhead(bag: Bag, { raw, defaultOf }: PhotoFacts): boolean {
  const tools = raw ? [...TOOLS_AHEAD, RAW_TOOL_AHEAD] : TOOLS_AHEAD;
  return tools.some((key) => isOn(bag[key] ?? defaultOf(key)));
}

/** Whether the edit whose history is `stack`, standing on `cursor`, keeps the
 *  older reading. */
export function drawsFromSource(stack: readonly EditSnapshot[], cursor: number, facts: PhotoFacts): boolean {
  const { since, updateProcessing } = facts;
  const made = stack.slice(0, (stack[cursor] ? cursor : stack.length - 1) + 1);
  return made.reduce((older, { label, timestamp, params, paramBag = {} }) => {
    // Both steps carry the value the photo held before them.
    if (timestamp >= since && (label === RESET_LABEL || label === updateProcessing)) return false;
    const stored = paramBag[FROM_SOURCE_KEY];
    if (typeof stored === "number") return stored === 1;
    return older || (timestamp < since && (params.processVersion ?? 1) >= 2 && denoises(paramBag) && toolAhead(paramBag, facts));
  }, false);
}

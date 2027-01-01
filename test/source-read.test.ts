// Which photos keep the noise reduction made from the plain source, as before
// 1.4.0, and which get the one made from the photo as the tools ahead of it
// leave it. An edit that had another of those tools at work keeps its look
// until its owner updates it; everything else can't tell the two apart.
// Run: npm test

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STAGE_ID } from "../src/methods.ts";
import type { EditSnapshot } from "../src/safelight.d.ts";
import { FROM_SOURCE_KEY, UPDATE_LABEL, drawsFromSource, type PhotoFacts } from "../src/source-read.ts";

const SINCE = 1000;
const DENOISE = { [`${STAGE_ID}.lumAmt`]: 50 };
const COLOUR = { [`${STAGE_ID}.colAmt`]: 20 };
const FRINGE = { "com.safelight.lens-correction.ca.tcaModel": 1 };
const FLAT = { "flat-field-dark-frame.correct.flatOn": 1 };
const BOTH = { ...DENOISE, ...FRINGE };
const ORIGINAL = "Original";

const step = (label: string, timestamp: number, paramBag: Record<string, unknown> = {}, processVersion = 2) =>
  ({ label, timestamp, paramBag, params: { processVersion } }) as EditSnapshot;
const facts = (over: Partial<PhotoFacts> = {}): PhotoFacts => ({
  since: SINCE,
  updateProcessing: "Update processing",
  raw: true,
  defaultOf: () => undefined,
  ...over,
});
const old = (stack: EditSnapshot[], cursor = stack.length - 1, over?: Partial<PhotoFacts>) => drawsFromSource(stack, cursor, facts(over));

describe("an edit made before with another tool ahead of the noise reduction", () => {
  it("keeps its look", () => {
    assert.equal(old([step(ORIGINAL, 1), step("Noise Reduction Luminance", 2, BOTH)]), true);
    assert.equal(old([step(ORIGINAL, 1), step("Noise Reduction Colour", 2, { ...COLOUR, ...FLAT })]), true);
  });

  it("keeps it through later steps, and while either tool is off for a while", () => {
    const stack = [step(ORIGINAL, 1), step("A", 2, BOTH), step("B", SINCE + 1, BOTH), step("C", SINCE + 2, FRINGE), step("D", SINCE + 3, BOTH)];
    assert.deepEqual([1, 2, 3, 4].map((at) => old(stack, at)), [true, true, true, true]);
  });

  it("reads a tool that is on by default, unless the photo turned it off or isn't a RAW", () => {
    const sharpening = (key: string) => (key === "capture-sharpening.sharpen.on" ? 1 : undefined);
    const stack = [step("A", 2, DENOISE)];
    assert.equal(old(stack, 0, { defaultOf: sharpening }), true);
    assert.equal(old(stack, 0), false);
    assert.equal(old(stack, 0, { defaultOf: sharpening, raw: false }), false);
    assert.equal(old([step("A", 2, { ...DENOISE, "capture-sharpening.sharpen.on": 0 })], 0, { defaultOf: sharpening }), false);
  });

  it("reads switches stored as true and false", () => {
    assert.equal(old([step("A", 2, { ...DENOISE, "retinex.msr.on": true })]), true);
    assert.equal(old([step("A", 2, { ...DENOISE, "retinex.msr.on": false })]), false);
  });

  it("gives it up at Update, Update processing and Reset, and Undo brings it back", () => {
    for (const label of ["Update processing", "Reset"]) {
      // Both carry the value the photo held.
      const stack = [step("A", 2, BOTH), step(label, SINCE + 1, { ...BOTH, [FROM_SOURCE_KEY]: 1 }), step("B", SINCE + 2, BOTH)];
      assert.deepEqual([0, 1, 2].map((at) => old(stack, at)), [true, false, false], label);
    }
    const updated = [step("A", 2, BOTH), step(UPDATE_LABEL, 5, { ...BOTH, [FROM_SOURCE_KEY]: 0 })];
    assert.deepEqual([0, 1].map((at) => old(updated, at)), [true, false]);
  });

  it("isn't updated by a step of that name from before", () => {
    assert.equal(old([step("A", 2, BOTH), step("Update processing", 3, BOTH)]), true);
  });
});

describe("every other edit", () => {
  it("draws from the photo as it stands", () => {
    assert.equal(old([]), false);
    assert.equal(old([step(ORIGINAL, 1)]), false);
    assert.equal(old([step("A", 2, DENOISE)]), false, "nothing else ahead");
    assert.equal(old([step("A", 2, FRINGE)]), false, "no noise reduction");
    assert.equal(old([step("A", 2, { ...FRINGE, [`${STAGE_ID}.detail`]: 20 })]), false, "a setting moved, nothing denoised");
    assert.equal(old([step("A", SINCE, BOTH)]), false, "begun since");
  });

  it("does so when the second tool came since", () => {
    assert.equal(old([step("A", 2, DENOISE), step("B", SINCE + 1, BOTH)]), false);
  });

  it("looks only at the steps the photo stands on", () => {
    assert.equal(old([step("A", 2, DENOISE), step("B", 3, BOTH)], 0), false);
  });

  // Version 1 reads the source whatever this says (readsCurrentFrom).
  it("leaves process version 1 to the stage", () => {
    assert.equal(old([step("A", 2, BOTH, 1)]), false);
    assert.equal(old([{ label: "A", timestamp: 2, params: {}, paramBag: BOTH } as EditSnapshot]), false);
  });
});

describe("the value stored with the photo", () => {
  it("decides over the dates, which differ on another computer", () => {
    assert.equal(old([step("A", 2, { ...BOTH, [FROM_SOURCE_KEY]: 0 })]), false);
    assert.equal(old([step("A", SINCE + 1, { ...BOTH, [FROM_SOURCE_KEY]: 1 })]), true);
  });

  it("reads a cursor outside the history as its last step", () => {
    assert.equal(old([step("A", 2, BOTH)], 7), true);
  });
});

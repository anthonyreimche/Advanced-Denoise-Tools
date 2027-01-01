// The noise reduction behind other tools on Safelight's real renderer (run with
// `npm run test:gpu`, which copies this file into a SafeLight checkout and runs
// it under its headless Chromium + SwiftShader rig). What the CPU suite cannot
// check:
//
//  • what a tool ahead in the decode phase did to the photo stays done at any
//    strength, with every method, through the RAW baseline tone;
//  • corners it brightened come out as clean as the centre;
//  • with no tool ahead, the result is the one made from the source;
//  • a photo that keeps the older reading, and one on process version 1, draws
//    exactly that.

import { describe, expect, it } from "vitest";
import { defaultMaskAdjustments, type DevelopParams, type Mask, type ProcessVersion } from "@/catalog/types";
import type { ProcessingStageContribution } from "@/extensions/types";
import { OPEN_PROBE, builtinStages, floatImage, identityParams, rendererBuildError, withRenderer, worstDifference, type FloatImage, type Frame } from "@/rendering/webgl/webgl.test-support";
import { ALGO_CODE, ALGO_KEY, FROM_SOURCE, STAGE_ID, stageFor } from "@adn/methods";

const W = 192;
const H = 128;
const RAW = { ...OPEN_PROBE, id: "test.adn-raw", sig: "test.adn-raw", skipBaseCurve: false };
const METHODS = ["wavelet", "bilateral", "nlm"] as const;
type Method = (typeof METHODS)[number];

const denoise = stageFor("wavelet") as ProcessingStageContribution;
/** The stage as every version before 1.4.0 had it: made from the source. */
const fromTheSource: ProcessingStageContribution = { ...denoise, reads: "source", readsCurrentFrom: undefined };

/** Squared distance from the centre, 1 in the corners. */
const r2 = (u: number, v: number) => (((u - 0.5) * W) ** 2 + ((v - 0.5) * H) ** 2) / ((W / 2) ** 2 + (H / 2) ** 2);
/** The light a fast lens leaves: a quarter of it in the corners. */
const fallOff = (u: number, v: number) => 1 - 0.75 * r2(u, v);

/** Undoes fallOff in the sensor's light, as a vignetting correction or a flat
 *  field does. */
const even: ProcessingStageContribution = {
  id: "test.even",
  name: "Even",
  phase: "decode",
  priority: 70,
  dormantWhen: { on: 0 },
  uniforms: [{ key: "on", glslType: "float", default: 0 }],
  glsl: `if (on > 0.5) {
    vec2 _p = (srcUv - 0.5) * vec2(${W}.0, ${H}.0);
    float _g = 1.0 / (1.0 - 0.75 * dot(_p, _p) / ${((W / 2) ** 2 + (H / 2) ** 2).toFixed(1)});
    lin = uApplyBaseCurve ? baselineTone(slUntone(lin) * _g) : lin * _g;
  }`,
};
const EVEN = { "test.even.on": 1 };

function bagFor(method: Method, amount: number, over: Record<string, number> = {}): Record<string, number> {
  const own = { [ALGO_KEY]: ALGO_CODE[method], lumAmt: amount, colAmt: amount, ...over };
  return Object.fromEntries(Object.entries(own).map(([key, value]) => [`${STAGE_ID}.${key}`, value]));
}

function random(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** An evenly lit grey through the lens, with photon noise of variance
 *  `shot` × light. */
function wall(level: number, shot: number): FloatImage {
  const next = random(7);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(next(), 1e-12))) * Math.cos(2 * Math.PI * next());
  return floatImage(W, H, (x, y) => {
    const v = level * fallOff((x + 0.5) / W, (y + 0.5) / H);
    return [0, 1, 2].map(() => v + gauss() * Math.sqrt(shot * v)) as [number, number, number];
  });
}

/** Edges, a fine pattern and noise. */
const SCENE = (() => {
  const next = random(11);
  return floatImage(W, H, (x, y) => {
    const v = (x > W / 2 ? 0.35 : 0.06) * (1 + 0.3 * Math.sin(x * 1.1) * Math.sin(y * 0.8)) * (y > H / 2 ? 1 : 0.5);
    return [v * (0.9 + 0.2 * next()), v * (0.9 + 0.2 * next()), 0.7 * v * (0.9 + 0.2 * next())];
  });
})();

function render(image: FloatImage, stage: ProcessingStageContribution, bag: Record<string, number>, processVersion: ProcessVersion = 2, over: Partial<DevelopParams> = {}): Frame {
  return withRenderer({ stages: [...builtinStages(), even, stage], pipeline: RAW }, (renderer) => {
    renderer.setImage(image);
    renderer.setParams(identityParams({ processVersion, ...over }));
    renderer.setContributedParams(bag);
    const frame = renderer.captureFloatFrame();
    if (!frame) throw new Error("captureFloatFrame returned null");
    return frame;
  });
}

/** Mean and spread of green over 16 × 16 pixels at each of `at`. */
function patch(frame: Frame, at: [number, number][]): { mean: number; spread: number } {
  const values = at.flatMap(([x0, y0]) => Array.from({ length: 256 }, (_, i) => frame.data[((y0 + (i >> 4)) * W + x0 + (i & 15)) * 4 + 1]));
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, spread: Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) };
}
/** A mask over the right half that brightens it. */
const RIGHT_HALF: Mask = {
  id: "m",
  name: "Mask",
  visible: true,
  invert: false,
  opacity: 100,
  adj: { ...defaultMaskAdjustments(), exposure: 80 },
  components: [{ id: "right", kind: "linear", mode: "add", invert: false, linear: { x0: 0.5, y0: 0, x1: 0.5001, y1: 0 } }],
};
const CENTRE: [number, number][] = [[80, 48], [96, 48], [80, 64], [96, 64]];
const CORNERS: [number, number][] = [[1, 1], [W - 17, 1], [1, H - 17], [W - 17, H - 17]];

describe("Advanced Denoise behind another tool", () => {
  it("compiles on every process version", () => {
    expect(rendererBuildError({ stages: [...builtinStages(), even, denoise] })).toBeNull();
  });

  for (const method of METHODS) {
    it(`leaves an evened wall even at any strength: ${method}`, () => {
      for (const amount of [0, 50, 100]) {
        const shares = [0.1, 0.4].map((level) => {
          const frame = render(wall(level, 0), denoise, { ...EVEN, ...bagFor(method, amount) });
          return patch(frame, [[0, 0]]).mean / patch(frame, CENTRE).mean;
        });
        console.log(`[adn-gpu] ${method} ${amount}: corner over centre ${shares.map((s) => (100 * s).toFixed(2)).join(", ")} %`);
        for (const share of shares) expect.soft(Math.abs(share - 1), `${method} ${amount}`).toBeLessThan(0.005);
      }
    });

    it(`stays even under a mask's own adjustments: ${method}`, () => {
      const frame = render(wall(0.1, 0), denoise, { ...EVEN, ...bagFor(method, 100) }, 2, { masks: [RIGHT_HALF] });
      const [left, right] = [[4, W / 2 - 20], [W / 2 + 4, W - 20]].map((xs) => xs.map((x) => patch(frame, [[x, x < W / 4 || x > (3 * W) / 4 ? 1 : 56]]).mean));
      console.log(`[adn-gpu] ${method}, masked half ${left.map((v) => v.toFixed(4)).join(" to ")}, ${right.map((v) => v.toFixed(4)).join(" to ")}`);
      expect(right[0] / left[1]).toBeGreaterThan(1.2);
      expect(Math.abs(left[0] / left[1] - 1)).toBeLessThan(0.005);
      expect(Math.abs(right[1] / right[0] - 1)).toBeLessThan(0.005);
    });

    // The corners hold twice the centre's noise once their light is evened.
    it(`takes as large a share of the noise from the corners as from the centre: ${method}`, () => {
      const image = wall(0.3, 0.0008);
      const before = render(image, denoise, EVEN);
      const after = render(image, denoise, { ...EVEN, ...bagFor(method, 100) });
      const left = [CENTRE, CORNERS].map((at) => patch(after, at).spread / patch(before, at).spread);
      console.log(`[adn-gpu] ${method}: ${(100 * left[0]).toFixed(1)} % of the centre's noise left, ${(100 * left[1]).toFixed(1)} % of the corners'`);
      expect(left[1]).toBeLessThan(left[0] * 1.3);
    });

    it(`gives the result made from the source when no tool is ahead: ${method}`, () => {
      const bag = bagFor(method, 100);
      const worst = worstDifference(render(SCENE, denoise, bag), render(SCENE, fromTheSource, bag));
      console.log(`[adn-gpu] ${method}, nothing ahead: worst difference ${worst.toExponential(2)}`);
      expect(worst).toBeLessThan(1e-3);
    });

    it(`draws the older result on a photo that keeps it, and on process version 1: ${method}`, () => {
      const bag = { ...EVEN, ...bagFor(method, 70) };
      const older = render(SCENE, fromTheSource, bag);
      const kept = worstDifference(render(SCENE, denoise, { ...bag, [`${STAGE_ID}.${FROM_SOURCE}`]: 1 }), older);
      const newer = worstDifference(render(SCENE, denoise, bag), older);
      const first = worstDifference(render(SCENE, denoise, bag, 1), render(SCENE, fromTheSource, bag, 1));
      console.log(`[adn-gpu] ${method}, a tool ahead: kept within ${kept.toExponential(2)}, the newer result differs by ${newer.toExponential(2)}; version 1 within ${first.toExponential(2)}`);
      expect(kept).toBeLessThan(1e-3);
      expect(newer).toBeGreaterThan(0.02);
      expect(first).toBe(0);
    });
  }
});

// The GLSL the stage ships, evaluated on the CPU. The scalar expressions in
// EXPR are written so they read the same in GLSL and JavaScript, and the stage
// splices them into its shaders as they are, so these tests run the exact maths
// the GPU runs.
// Run: npm test

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BILATERAL_REACH, EXPR, KNOBS, NLM_REACH, stageFor } from "../src/methods.ts";
import { capture, chromaNoise, fineEnergy, luma, read, residual, specks, structureKept, type Image, type RGB } from "./support/images.ts";

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
const GLSL = {
  mix: (a: number, b: number, t: number) => a + (b - a) * t,
  clamp,
  smoothstep: (e0: number, e1: number, x: number) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  },
  pow: Math.pow,
  sqrt: Math.sqrt,
  exp: Math.exp,
  exp2: (x: number) => 2 ** x,
  max: Math.max,
  min: Math.min,
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
};

function evaluate(expr: string, vars: Record<string, number>): number {
  const scope = { ...GLSL, ...vars };
  return new Function(...Object.keys(scope), `return (${expr});`)(...Object.values(scope)) as number;
}

/** `expr` as a function of `names`, built once for the image runs. */
function compile(expr: string, names: string[]): (...args: number[]) => number {
  const run = new Function(...Object.keys(GLSL), ...names, `return (${expr});`) as (...args: unknown[]) => number;
  const helpers = Object.values(GLSL);
  return (...args) => run(...helpers, ...args);
}

const grey = (v: number): RGB => [v, v, v];
const positiveLuma = (p: number[]) => Math.max(luma(p.map((v) => Math.max(v, 0)) as RGB), 1e-5);

/** Share of a flat tone's noise that survives `run`. */
function noiseLeft(run: (img: Image) => Image, tone: number, shot: number, size = 32): number {
  const { clean, noisy } = capture(size, () => tone, shot);
  return residual(run(noisy), clean) / residual(noisy, clean);
}

const B3 = [0.0625, 0.25, 0.375, 0.25, 0.0625];

interface WaveletSettings {
  detail?: number;
  scales?: number;
  shadow?: number;
  highlight?: number;
  /** What the tools ahead multiplied the noise by. */
  lift?: number;
}

// The wavelet passes on the CPU, as ATROUS_GLSL runs them.
function wavelet(img: Image, { detail = KNOBS.detail.default, scales = 5, shadow = 0, highlight = 0, lift = 1 }: WaveletSettings = {}): Image {
  const zone = compile(EXPR.zone, ["_lz", "shadow", "highlight"]);
  const threshold = compile(EXPR.atrousThreshold, ["detail", "_pass", "_zone", "_lift"]);
  const deviation = compile(EXPR.atrousDeviation, ["_ls", "_r0"]);
  const spread = compile(EXPR.atrousSpread, ["_m1", "_m2", "_a"]);
  const standOut = compile(EXPR.atrousStandOut, ["_e", "_T"]);
  const keep = compile(EXPR.shrinkKeep, ["_x"]);
  const shrunk = compile(EXPR.atrousLuma, ["_lS", "_lD", "_kL"]);
  const lumaDiff = compile(EXPR.edgeLumaDiff, ["_ls", "_lc"]);
  const chromaDiff = compile(EXPR.chromaDiff, ["_s", "_rc", "_dl"]);
  const colourWeight = compile(EXPR.atrousColourWeight, ["_dl", "_dc2", "_lift"]);
  const recombine = compile(EXPR.atrousRecombine, ["_E", "_lE", "_L"]);
  let prev = img;
  for (let _pass = 0; _pass < scales; _pass++) {
    const sc = 2 ** _pass;
    const px: RGB[] = [];
    for (let y = 0; y < img.size; y++) {
      for (let x = 0; x < img.size; x++) {
        const ctr = read(prev, x, y);
        const rc = ctr.map((v) => Math.sqrt(Math.max(v, 0)));
        const _lc = luma(ctr);
        const _r0 = Math.sqrt(Math.max(_lc, 1e-5));
        const S = [0, 0, 0];
        const E = [0, 0, 0];
        let we = 0;
        let m1 = 0;
        let m2 = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const s = read(prev, x + dx * sc, y + dy * sc);
            const b = B3[dx + 2] * B3[dy + 2];
            const u = deviation(luma(s), _r0);
            m1 += b * u;
            m2 += b * u * u;
            const _dl = lumaDiff(luma(s), _lc);
            const _dc2 = s.reduce((sum, v, i) => sum + chromaDiff(v, rc[i], _dl) ** 2, 0);
            const ww = b * colourWeight(_dl, _dc2, lift);
            for (let i = 0; i < 3; i++) {
              S[i] += s[i] * b;
              E[i] += s[i] * ww;
            }
            we += ww;
          }
        }
        for (let i = 0; i < 3; i++) E[i] /= we;
        const _lS = positiveLuma(S);
        const _lD = positiveLuma(ctr);
        const _lE = positiveLuma(E);
        const _T = threshold(detail, _pass, zone(_lS, shadow, highlight), lift);
        const _e = spread(m1, m2, Math.sqrt(_lS) - _r0);
        const _L = shrunk(_lS, _lD, keep(standOut(_e, _T)));
        px.push(E.map((e) => recombine(e, _lE, _L)) as RGB);
      }
    }
    prev = { size: img.size, px };
  }
  return prev;
}

// Scenes from the photos the denoise was checked on: water's low, smooth
// ripples, an animal's fine fur, a small dark eye.
const ripples = (x: number, y: number) => 0.1 * (1 + 0.15 * Math.sin((2 * Math.PI * (x + 0.3 * y)) / 24));
const fur = (x: number, y: number) => 0.08 * (1 + 0.25 * Math.sin(x * 1.3) * Math.sin(y * 0.9));
const eye = (x: number, y: number) => ((x - 16) ** 2 + (y - 16) ** 2 <= 2 ? 0.004 : 0.06);
// Fur beside water, over a step in brightness.
const textured = (x: number, y: number) => (x < 30 ? fur(x, y) : ripples(x, y)) + (y > 40 ? 0.1 : 0);

/** Whether each value is below the one before it. */
const falling = (values: number[]) => values.every((v, i) => i === 0 || v < values[i - 1]);

describe("Wavelet", () => {
  for (const [iso, shot] of [["a clean", 0.0004], ["a moderate-ISO", 0.0016]] as const) {
    it(`keeps the low ripples of water in ${iso} photo at the default Detail`, () => {
      const { clean, noisy } = capture(72, ripples, shot);
      const kept = structureKept(wavelet(noisy), clean);
      assert.ok(kept > 0.75, `${(kept * 100).toFixed(0)}% of the ripples kept`);
    });
  }

  it("keeps fine fur at the default Detail", () => {
    const { clean, noisy } = capture(72, fur, 0.0016);
    const kept = structureKept(wavelet(noisy), clean);
    assert.ok(kept > 0.45, `${(kept * 100).toFixed(0)}% of the fur kept`);
  });

  it("keeps a small dark eye dark", () => {
    const { noisy } = capture(32, eye, 0.0016);
    const out = luma(read(wavelet(noisy), 16, 16));
    assert.ok(out < 0.012, `the eye comes out at ${out.toFixed(4)}`);
  });

  it("can't posterise a smooth gradient: it comes through untouched at any Detail", () => {
    const tone = (x: number) => 0.05 + 0.2 * (x / 159);
    const { clean } = capture(160, tone, 0, 0);
    for (const detail of [0, 50, 100]) {
      const out = wavelet(clean, { detail });
      for (let x = 64; x < 96; x++) assert.ok(Math.abs(read(out, x, 80)[1] - tone(x)) < 1e-9, `Detail ${detail} at x ${x}`);
    }
  });

  it("removes more noise as Detail falls, and most of a high-ISO photo's at Detail 0", () => {
    const left = [0, 50, 100].map((detail) => noiseLeft((img) => wavelet(img, { detail }), 0.12, 0.0064));
    assert.ok(left[0] < left[1] && left[1] < left[2], left.map((v) => v.toFixed(2)).join(" "));
    assert.ok(left[0] < 0.3, `Detail 0 leaves ${left[0].toFixed(2)}`);
  });

  for (const [tone, shot] of [[0.12, 0.0064], [0.05, 0.0016]] as const) {
    it(`leaves fewer lone specks than the capture had, at the default Detail (tone ${tone})`, () => {
      const { noisy } = capture(64, () => tone, shot);
      const [before, after] = [specks(noisy), specks(wavelet(noisy))];
      assert.ok(after < before, `${before} specks before, ${after} after`);
    });
  }

  it("keeps a hard mountain/sky ridge at the default Detail", () => {
    const { clean } = capture(32, (x) => (x < 16 ? 0.02 : 0.5), 0, 0);
    const out = wavelet(clean);
    assert.ok(Math.abs(luma(read(out, 15, 16)) - 0.02) < 0.002, `dark side ${luma(read(out, 15, 16))}`);
    assert.ok(Math.abs(luma(read(out, 16, 16)) - 0.5) < 0.01, `bright side ${luma(read(out, 16, 16))}`);
  });

  it("keeps a colour edge between tones of the same brightness", () => {
    const red: RGB = [0.3, 0.05, 0.05];
    const green: RGB = [0.05, 0.05 + (luma(red) - luma([0.05, 0.05, 0.05])) / 0.7152, 0.05];
    const img: Image = { size: 32, px: Array.from({ length: 32 * 32 }, (_, i) => (i % 32 < 16 ? red : green)) };
    const out = read(wavelet(img), 15, 16);
    out.forEach((v, i) => assert.ok(Math.abs(v - red[i]) < 0.05 * red[i] + 0.002, `channel ${i}: ${v} for ${red[i]}`));
  });

  it("removes colour noise at every Detail", () => {
    for (const detail of [0, 100]) {
      const { noisy } = capture(32, () => 0.12, 0.0064);
      const left = chromaNoise(wavelet(noisy, { detail })) / chromaNoise(noisy);
      assert.ok(left < 0.3, `Detail ${detail} leaves ${left.toFixed(2)} of the colour noise`);
    }
  });

  it("is what the wavelet pass runs", () => {
    const pass = stageFor("wavelet")?.passes?.[1];
    const glsl = `${pass?.helpers ?? ""}${pass?.glsl ?? ""}`;
    for (const expr of [
      EXPR.zone,
      EXPR.atrousThreshold,
      EXPR.atrousDeviation,
      EXPR.atrousSpread,
      EXPR.atrousStandOut,
      EXPR.shrinkKeep,
      EXPR.atrousLuma,
      EXPR.edgeLumaDiff,
      EXPR.chromaDiff,
      EXPR.atrousColourWeight,
      EXPR.atrousRecombine,
    ]) {
      assert.ok(glsl.includes(expr), expr);
    }
  });
});

describe("Shadows and Highlights", () => {
  const zone = (_lz: number, shadow: number, highlight: number) => evaluate(EXPR.zone, { _lz, shadow, highlight });

  it("adds denoise to bright tones with Highlights", () => {
    assert.equal(zone(0.4, 0, 0), 1);
    assert.ok(zone(0.4, 0, 100) > 1.5);
    assert.ok(zone(0.25, 0, 100) > zone(0.25, 0, 0));
  });

  it("leaves the dark tones to Shadows", () => {
    assert.ok(zone(0.02, 0, 100) < 1.01);
    assert.ok(zone(0.02, 100, 0) > 1.5);
  });

  it("removes more of the wavelet's noise in the dark tones with Shadows", () => {
    const plain = noiseLeft((img) => wavelet(img), 0.02, 0.0016);
    const lifted = noiseLeft((img) => wavelet(img, { shadow: 100 }), 0.02, 0.0016);
    assert.ok(lifted < plain - 0.05, `Shadows 0 leaves ${plain.toFixed(2)}, Shadows 100 ${lifted.toFixed(2)}`);
  });
});

// The non-local means pass on the CPU, as NLM_GLSL runs it.
function nlm(img: Image, strength: number, quality: number, _lift = 1): Image {
  const _h2 = evaluate(EXPR.nlmH2, { strength, _lift });
  const ring = compile(EXPR.nlmRing, ["_r", "quality"]);
  const diff = compile(EXPR.nlmDiff, ["_pa", "_pb"]);
  const weight = compile(EXPR.nlmWeight, ["_pd", "_h2", "_ring"]);
  const px: RGB[] = [];
  for (let y = 0; y < img.size; y++) {
    for (let x = 0; x < img.size; x++) {
      const acc = [0, 0, 0];
      let w = 0;
      for (let oy = -NLM_REACH; oy <= NLM_REACH; oy++) {
        for (let ox = -NLM_REACH; ox <= NLM_REACH; ox++) {
          const _ring = ring(Math.max(Math.abs(ox), Math.abs(oy)), quality);
          if (_ring <= 0) continue;
          let _pd = 0;
          for (let py = -1; py <= 1; py++) {
            for (let pxo = -1; pxo <= 1; pxo++) {
              const a = read(img, x + pxo, y + py);
              const b = read(img, x + ox + pxo, y + oy + py);
              for (let i = 0; i < 3; i++) _pd += diff(a[i], b[i]) ** 2;
            }
          }
          const ww = weight(_pd / 9, _h2, _ring);
          const s = read(img, x + ox, y + oy);
          for (let i = 0; i < 3; i++) acc[i] += s[i] * ww;
          w += ww;
        }
      }
      px.push(acc.map((v) => v / w) as RGB);
    }
  }
  return { size: img.size, px };
}

describe("Non-local means Strength", () => {
  const left = (tone: number, shot: number, strengths: number[]) => strengths.map((s) => noiseLeft((img) => nlm(img, s, 0), tone, shot, 24));

  for (const [name, tone] of [["mid tones", 0.18], ["dark tones", 0.02]] as const) {
    it(`works from the bottom of the range on a high-ISO photo, in the ${name}`, () => {
      const [s0, s25, s50, s75, s100] = left(tone, 0.0064, [0, 25, 50, 75, 100]);
      assert.ok(s25 < 0.9, `Strength 25 leaves ${s25.toFixed(2)}`);
      assert.ok(s50 < 0.6, `the default leaves ${s50.toFixed(2)}`);
      assert.ok(s0 >= s25 && s25 > s50 && s50 > s75 && s75 >= s100, [s0, s25, s50, s75, s100].map((v) => v.toFixed(2)).join(" "));
    });
  }

  it("leaves most of a moderate photo's noise at Strength 0", () => {
    const [s0] = left(0.18, 0.0016, [0]);
    assert.ok(s0 > 0.6, `Strength 0 leaves ${s0.toFixed(2)}`);
  });

  it("is what the non-local means pass runs", () => {
    const glsl = stageFor("nlm")?.passes?.[1].glsl ?? "";
    for (const expr of [EXPR.nlmH2, EXPR.nlmRing, EXPR.nlmDiff, EXPR.nlmWeight]) {
      assert.ok(glsl.includes(expr), expr);
    }
  });
});

describe("Non-local means Quality", () => {
  it("compares patches of the same size at every Quality", () => {
    const glsl = stageFor("nlm")?.passes?.[1].glsl ?? "";
    assert.ok(glsl.includes("readPrev(vUv + _p * uTexel)"), "centre patch");
    assert.ok(glsl.includes("readPrev(vUv + (_off + _p) * uTexel)"), "candidate patch, one pixel per tap like the centre's");
  });

  it("searches the 5×5 window at Quality 0 and takes in the ring beyond it as it rises", () => {
    for (const quality of [0, 40, 100]) {
      for (const r of [0, 1, 2]) assert.equal(evaluate(EXPR.nlmRing, { _r: r, quality }), 1, `Quality ${quality}, ring ${r}`);
    }
    assert.equal(evaluate(EXPR.nlmRing, { _r: 3, quality: 0 }), 0);
    assert.ok(evaluate(EXPR.nlmRing, { _r: 3, quality: 40 }) > 0);
    assert.ok(evaluate(EXPR.nlmRing, { _r: 3, quality: 100 }) > evaluate(EXPR.nlmRing, { _r: 3, quality: 40 }));
    assert.equal(NLM_REACH, 3);
  });

  // At the top of the Strength range nearly every candidate counts in full, and
  // a ring weighed as fully as the window inside it brings fine texture back.
  for (const shot of [0.0016, 0.0064]) {
    it(`takes fine detail down further as it rises, at Strength 100 (shot ${shot})`, () => {
      const { noisy } = capture(56, textured, shot);
      const left = [0, 25, 50, 75, 100].map((q) => fineEnergy(nlm(noisy, 100, q)));
      assert.ok(falling(left), left.map((v) => v.toFixed(4)).join(" "));
    });
  }

  for (const strength of [50, 100]) {
    it(`removes more noise as it rises, at Strength ${strength}`, () => {
      const [q0, q50, q100] = [0, 50, 100].map((q) => noiseLeft((img) => nlm(img, strength, q), 0.18, 0.0064, 24));
      assert.ok(q0 > q50 && q50 > q100, [q0, q50, q100].map((v) => v.toFixed(3)).join(" "));
    });
  }
});

const TENT = [0.25, 0.5, 0.25];

// The bilateral pass on the CPU, as BILATERAL_GLSL runs it.
function bilateral(img: Image, radius: number, bilateralDetail: number, _lift = 1): Image {
  const reach = evaluate(EXPR.bilateralReach, { radius });
  const _edge = evaluate(EXPR.bilateralEdge, { bilateralDetail, _lift });
  const spatial = compile(EXPR.bilateralSpatial, ["_d2", "radius"]);
  const lumaDiff = compile(EXPR.edgeLumaDiff, ["_ls", "_lc"]);
  const range = compile(EXPR.bilateralRange, ["_dl", "_edge"]);
  const px: RGB[] = [];
  for (let y = 0; y < img.size; y++) {
    for (let x = 0; x < img.size; x++) {
      let _lc = 0;
      for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) _lc += TENT[gx + 1] * TENT[gy + 1] * luma(read(img, x + gx, y + gy));
      const acc = [0, 0, 0];
      let w = 0;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const s = read(img, x + dx, y + dy);
          const ww = spatial(dx * dx + dy * dy, radius) * range(lumaDiff(luma(s), _lc), _edge);
          for (let i = 0; i < 3; i++) acc[i] += s[i] * ww;
          w += ww;
        }
      }
      px.push(acc.map((v) => v / w) as RGB);
    }
  }
  return { size: img.size, px };
}

describe("Bilateral", () => {
  const glsl = () => stageFor("bilateral")?.passes?.[1].glsl ?? "";

  it("keeps a small dark eye dark at the default settings", () => {
    for (const radius of [2, 3]) {
      const { noisy } = capture(32, eye, 0.0016);
      const out = luma(read(bilateral(noisy, radius, KNOBS.bilateralDetail.default), 16, 16));
      assert.ok(out < 0.012, `Radius ${radius}: the eye comes out at ${out.toFixed(4)}`);
    }
  });

  it("still smooths noise at the default settings", () => {
    for (const shot of [0.0016, 0.0064]) {
      const left = noiseLeft((img) => bilateral(img, KNOBS.radius.default, KNOBS.bilateralDetail.default), 0.12, shot);
      assert.ok(left < 0.3, `${shot}: ${left.toFixed(2)} left`);
    }
  });

  // Judged against its own noisy centre, the edge test turns neighbours away
  // for the centre's noise as much as for an edge, so a wider reach added
  // little and, on texture, less than a narrower one.
  for (const shot of [0.0016, 0.0064]) {
    it(`smooths more as Radius rises, on a textured photo (shot ${shot})`, () => {
      const { noisy } = capture(64, textured, shot);
      const left = [1, 1.5, 2, 2.5, 3].map((radius) => fineEnergy(bilateral(noisy, radius, KNOBS.bilateralDetail.default)));
      assert.ok(falling(left), left.map((v) => v.toFixed(3)).join(" "));
    });
  }

  it("reads every pixel under its footprint, so a wide Radius leaves no grid", () => {
    assert.ok(glsl().includes("readPrev(vUv + _o * uTexel)"));
    assert.ok(!/radius\s*\*\s*uTexel/.test(glsl()));
    assert.ok(glsl().includes(`for (int dy = -${BILATERAL_REACH}; dy <= ${BILATERAL_REACH}; dy++)`));
  });

  it("reaches as far as the largest Radius needs", () => {
    assert.ok(BILATERAL_REACH >= evaluate(EXPR.bilateralReach, { radius: KNOBS.radius.max }));
    for (const radius of [1, 1.5, 2, 2.3, 3]) assert.equal(evaluate(EXPR.bilateralReach, { radius }), Math.floor(2 * radius + 1e-9), String(radius));
  });

  it("keeps the footprint it had: two taps of Radius either way, weighted as before", () => {
    for (const radius of [1, 2, 3]) {
      for (const [dx, dy] of [[1, 0], [2, 1], [2, 2]]) {
        const old = Math.exp(-(dx * dx + dy * dy) / 8);
        const now = evaluate(EXPR.bilateralSpatial, { _d2: (dx * radius) ** 2 + (dy * radius) ** 2, radius });
        assert.ok(Math.abs(now - old) < 1e-9, `radius ${radius} tap ${dx},${dy}`);
      }
    }
  });

  it("is what the bilateral pass runs", () => {
    for (const expr of [EXPR.bilateralReach, EXPR.bilateralSpatial, EXPR.bilateralEdge, EXPR.edgeLumaDiff, EXPR.bilateralRange]) {
      assert.ok(glsl().includes(expr), expr);
    }
    assert.ok(glsl().includes("_lc += adnTent(gx) * adnTent(gy) * luma(readPrev(vUv + vec2(float(gx), float(gy)) * uTexel));"));
    assert.ok(stageFor("bilateral")?.passes?.[1].helpers?.includes("float adnTent(int d) { return d == 0 ? 0.5 : 0.25; }"));
  });
});

describe("Blend", () => {
  function blend(lin: RGB, den: RGB, lumAmount: number, colAmount: number): RGB {
    const _lc = Math.max(luma(lin.map((v) => Math.max(v, 0)) as RGB), 1e-4);
    const _ld = Math.max(luma(den.map((v) => Math.max(v, 0)) as RGB), 1e-4);
    const _nl = GLSL.mix(_lc, _ld, lumAmount);
    const _k = evaluate(EXPR.lumaRatio, { _nl, _lc });
    return lin.map((v, i) => {
      const _ch = GLSL.mix(v / _lc, den[i] / _ld, colAmount);
      return evaluate(EXPR.recombine, { _ch, _chD: den[i] / _ld, _lc, _k, _nl });
    }) as RGB;
  }
  const tint = (p: RGB) => p.map((v) => v / luma(p));
  const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

  it("lifts a dark speck in the colour around it, not an amplified tint of its own", () => {
    const speck: RGB = [0.006, 0.002, 0.0005];
    const water: RGB = [0.02, 0.03, 0.05];
    const out = blend(speck, water, 1, 0);
    assert.ok(Math.abs(luma(out) - luma(water)) < 1e-9);
    const off = distance(tint(out), tint(water)) / distance(tint(speck), tint(water));
    assert.ok(off < 0.25, `the speck keeps ${(off * 100).toFixed(0)}% of its own tint`);
  });

  it("keeps a pixel's own colour when its brightness barely moves", () => {
    const lin: RGB = [0.1, 0.2, 0.3];
    const out = blend(lin, grey(luma(lin) * 1.2), 1, 0);
    out.forEach((v, i) => assert.ok(Math.abs(v - lin[i] * 1.2) < 1e-9));
  });

  it("darkens a pixel by scaling its own colour", () => {
    const lin: RGB = [0.3, 0.2, 0.1];
    const out = blend(lin, [0.01, 0.02, 0.06], 1, 0);
    const scale = out[0] / lin[0];
    out.forEach((v, i) => assert.ok(Math.abs(v - lin[i] * scale) < 1e-9, `channel ${i}`));
  });

  it("is what the blend runs", () => {
    const glsl = stageFor("wavelet")?.glsl ?? "";
    assert.ok(glsl.includes(`float _k = ${EXPR.lumaRatio};`));
    assert.ok(glsl.includes(`lin = ${EXPR.recombine};`));
  });
});

// A vignetting correction or a flat field multiplies a dark corner's light and
// its noise alike, and square roots no longer even that out: light lifted four
// times holds twice the noise of light that came that bright.
describe("Light lifted ahead of the noise reduction", () => {
  const GAIN = 4;
  const TONE = 0.2;
  const lifted = (): Image => {
    const { noisy } = capture(32, () => TONE / GAIN, 0.0016);
    return { size: noisy.size, px: noisy.px.map((p) => p.map((v) => v * GAIN) as RGB) };
  };
  const clean = capture(32, () => TONE, 0, 0).clean;
  const METHODS: [string, (img: Image, lift: number) => Image][] = [
    ["Wavelet", (img, lift) => wavelet(img, { lift })],
    ["Bilateral", (img, lift) => bilateral(img, KNOBS.radius.default, KNOBS.bilateralDetail.default, lift)],
    ["Non-local means", (img, lift) => nlm(img, KNOBS.strength.default, 0, lift)],
  ];
  const share = (run: (img: Image) => Image, img: Image) => residual(run(img), clean) / residual(img, clean);

  for (const [name, run] of METHODS) {
    it(`loses as large a share of its noise as the same noise does unlifted, with ${name}`, () => {
      const plain = share((img) => run(img, 1), capture(32, () => TONE, 0.0016).noisy);
      const measured = share((img) => run(img, Math.sqrt(GAIN)), lifted());
      const ignored = share((img) => run(img, 1), lifted());
      const text = `${plain.toFixed(3)} left unlifted, ${measured.toFixed(3)} lifted, ${ignored.toFixed(3)} lifted and not allowed for`;
      assert.ok(Math.abs(measured / plain - 1) < 0.15, text);
      assert.ok(ignored > measured * 1.15, text);
    });
  }

  it("is measured against the source, and never asks for less than before", () => {
    const lift = (_now: number, _was: number) => evaluate(EXPR.lift, { _now, _was });
    assert.equal(lift(0.2, 0.2), 1);
    assert.ok(Math.abs(lift(0.2, 0.05) - 2) < 1e-3);
    assert.equal(lift(0.05, 0.2), 1);
    assert.ok(lift(1, 0) <= 4);
    assert.ok(stageFor("wavelet")?.passes?.[1].helpers?.includes(EXPR.lift));
  });
});

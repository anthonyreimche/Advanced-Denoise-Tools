// Denoise methods. One processing stage carries all three methods in a single
// pre-pass; the `algo` uniform picks which one runs, so each photo renders by
// the method its edit stores and changing the Preference leaves it alone. The
// Preference only sets `algo`'s default: the method for photos that store none.
//
// Shared model: the pre-pass produces a fully-denoised linear image exposed to
// the inline blend as `vec3 stageResult`; the inline blend mixes it into the
// develop pipeline's scene-linear `lin` with independent luminance/colour
// strength.
//
// The pre-pass denoises the photo as the tools ahead of it in the decode phase
// leave it (a lens's vignetting correction, a flat field, another denoiser).
// Made from the plain source, as it was before 1.4.0, its result put back what
// they had changed. source-read.ts says which photos still get that one.
//
// NOTE on naming: uniform keys are string-replaced into the GLSL by the host's
// namespacer, so a key must never be a substring of a GLSL builtin — in
// particular not `luma` (that would clobber the luma() helper). Hence lumAmt/colAmt.

import type { ProcessingStageContribution, UniformDeclaration } from "./safelight";

export const STAGE_ID = "advanced-denoise.nr";

/** How many pixels the bilateral filter reaches either way at most: twice the
 *  largest Radius. */
export const BILATERAL_REACH = 6;

/** How far non-local means searches either way at most: the 5×5 window and,
 *  as Quality rises, the ring of pixels around it. */
export const NLM_REACH = 3;

export type Method = "off" | "wavelet" | "bilateral" | "nlm";
type ActiveMethod = Exclude<Method, "off">;

/** The per-photo method uniform, `{STAGE_ID}.algo` in the param bag. */
export const ALGO_KEY = "algo";
export const ALGO_CODE: Record<ActiveMethod, number> = { wavelet: 1, bilateral: 2, nlm: 3 };
/** The computed uniform that is 1 on a photo whose noise reduction is still made
 *  from the plain source (source-read.ts), else 0. Computed, so a paste, a
 *  preset or Copy Settings never carries it to another photo. */
export const FROM_SOURCE = "fromSource";

/** The names the panel's method buttons and History give each method. */
export const METHOD_LABELS: Record<ActiveMethod, string> = { wavelet: "Wavelet", bilateral: "Bilateral", nlm: "NLM" };

export interface Knob {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  // Alt/Ctrl-drag preview ("CTRL view") mode, matching the core Detail panel's
  // develop-store.sharpenViz uniform: 1 = masking, 2 = detail/edge signal,
  // 3 = luminance (greyscale), 4 = chroma (colour-noise reveal). Omitted = none.
  // Mirrors the built-in NR convention: colour knob reveals chroma, everything
  // else shows the luminance result of the denoise.
  viz?: number;
}

export const KNOBS: Record<string, Knob> = {
  lumAmt: { key: "lumAmt", label: "Luminance", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  colAmt: { key: "colAmt", label: "Colour", min: 0, max: 100, step: 1, default: 0, viz: 4 },
  detail: { key: "detail", label: "Detail", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  scales: { key: "scales", label: "Scales", min: 1, max: 5, step: 1, default: 5, viz: 3 },
  shadow: { key: "shadow", label: "Shadows", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  highlight: { key: "highlight", label: "Highlights", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  radius: { key: "radius", label: "Radius", min: 1, max: 3, step: 0.1, default: 2, viz: 3 },
  bilateralDetail: { key: "bilateralDetail", label: "Detail", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  strength: { key: "strength", label: "Strength", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  quality: { key: "quality", label: "Quality", min: 0, max: 100, step: 1, default: 0, viz: 3 },
};

const uni = (knob: Knob): UniformDeclaration => ({
  key: knob.key,
  glslType: "float",
  default: knob.default,
  range: { min: knob.min, max: knob.max, step: knob.step },
  label: knob.label,
});

const fromSource: UniformDeclaration = { key: FROM_SOURCE, glslType: "int", default: 0, computed: true };

const algoUniform = (method: ActiveMethod): UniformDeclaration => ({
  key: ALGO_KEY,
  glslType: "float",
  default: ALGO_CODE[method],
  range: { min: 1, max: 3, step: 1 },
  label: "Method",
  display: { options: (Object.keys(ALGO_CODE) as ActiveMethod[]).map((m) => ({ value: ALGO_CODE[m], label: METHOD_LABELS[m] })) },
});

/** Scalar expressions spliced into the shaders as written. Each reads the same
 *  in GLSL and JavaScript (`_s`, `_E`, `_ch`, `_chD` and `_pa` are vec3 in
 *  GLSL, one channel in JavaScript), so the tests evaluate the exact maths the
 *  GPU runs.
 *
 *  Tones are compared as square roots of the linear values. That evens out
 *  photon noise, which grows with brightness, so one Detail or Strength setting
 *  means the same in the shadows as in the sky.
 *
 *  A tool ahead that brightens a part, as a vignetting correction does the
 *  corners, multiplies light and noise alike, which leaves that noise stronger
 *  than light of its new brightness has: by the square root of the gain. Every
 *  measure of what counts as noise is multiplied by that (`_lift`), so the
 *  corners come out as clean as the centre. It is never below 1: a part made
 *  darker may have had a dark frame taken off it, which takes light away and
 *  leaves the noise.
 *
 *  The wavelet splits each scale's brightness detail off a plain B3 smoothing
 *  and keeps it by how far the detail around the pixel stands above that
 *  scale's share of the noise. The smoothing reproduces a gradient exactly, so
 *  nothing can posterise, and the threshold falls with the noise from scale to
 *  scale, so coarse structure (water's ripples, a face) is never smoothed away
 *  the way a fixed edge-stop over five dilations smoothed it. Judging the
 *  neighbourhood rather than the pixel alone lets texture and edges, which
 *  their neighbours share, through, while a lone noise peak goes with the
 *  noise around it instead of being left standing as a speck. The spread is
 *  summed from deviations off the centre's own value, which keeps it exact at
 *  the coarse scales' small thresholds. Colour takes an edge-avoiding average
 *  instead, which stops at brightness and colour edges alike.
 *
 *  The bilateral edge test compares each neighbour with a lightly smoothed
 *  centre. Against the noisy centre it turned neighbours away for the
 *  centre's own noise, which kept noise peaks and left a wider Radius little
 *  to add.
 *
 *  Non-local means weighs a candidate by a long-tailed falloff of its patch
 *  distance, so each Strength step averages a little more on a clean photo
 *  and a high-ISO one alike rather than switching on over a narrow band.
 *  Quality adds the ring beyond the 5×5 search: more candidates, never fewer.
 *  The ring weighs less than the window inside it: at high Strength, where
 *  nearly every candidate counts in full, a ring weighed as fully makes a box
 *  whose ripple brings fine texture back.
 *
 *  The blend scales a pixel's own colour by at most 1.25× when it brightens
 *  and makes up the rest in the denoised colour around it: a dark speck's own
 *  colour is mostly noise, and lifting it as it was paints a fringe. */
export const EXPR = {
  zone: "clamp(1.0 + (shadow / 100.0) * (1.0 - smoothstep(0.0, 0.35, _lz)) + (highlight / 100.0) * smoothstep(0.15, 0.6, _lz), 0.0, 2.0)",
  lift: "sqrt(clamp((max(_now, 0.0) + 1e-5) / (max(_was, 0.0) + 1e-5), 1.0, 16.0))",
  atrousThreshold: "_lift * 0.1 * pow(0.06, detail / 100.0) * (_pass < 0.5 ? 0.89 : 0.2 * pow(0.47, _pass - 1.0)) * _zone",
  atrousDeviation: "sqrt(max(_ls, 1e-5)) - _r0",
  atrousSpread: "max(_m2 - _a * (2.0 * _m1 - _a), 0.0)",
  atrousStandOut: "sqrt(1.4 * _e) / max(_T, 1e-6)",
  shrinkKeep: "_x * _x / (_x * _x + 1.0)",
  atrousLuma: "_lS + (_lD - _lS) * _kL",
  chromaDiff: "sqrt(max(_s, 0.0)) - _rc - _dl",
  atrousColourWeight: "exp((-(_dl * _dl) / (2.0 * 0.06 * 0.06) - _dc2 / (2.0 * 0.08 * 0.08)) / (_lift * _lift))",
  atrousRecombine: "_E / _lE * _L",
  edgeLumaDiff: "sqrt(max(_ls, 0.0)) - sqrt(max(_lc, 0.0))",
  bilateralReach: "floor(2.0 * radius + 0.001)",
  bilateralSpatial: "exp(-_d2 / (8.0 * radius * radius))",
  bilateralEdge: "_lift * mix(0.05, 0.011, bilateralDetail / 100.0)",
  bilateralRange: "exp(-(_dl * _dl) / (2.0 * _edge * _edge + 1e-6))",
  nlmH2: "_lift * _lift * 0.00025 * pow(300.0, strength / 100.0)",
  nlmRing: "_r > 2.5 ? 0.4 * quality / 100.0 : 1.0",
  nlmDiff: "sqrt(max(_pa, 0.0)) - sqrt(max(_pb, 0.0))",
  nlmWeight: "_ring / (1.0 + (_pd / (_h2 + 1e-6)) * (_pd / (_h2 + 1e-6)))",
  lumaRatio: "min(_nl / _lc, 1.25)",
  recombine: "_ch * (_lc * _k) + _chD * (_nl - _lc * _k)",
} as const;

const INLINE_UNIFORMS = [KNOBS.lumAmt, KNOBS.colAmt].map(uni);

// Inline blend on scene-linear `lin`, luma-normalized so luminance and colour
// denoise are independent and flat areas keep saturation. Colours outside the
// sRGB primaries arrive with channels below black, and their luma can sit at or
// below zero while a channel doesn't; dividing by it would blow those channels
// up. So the ratios divide by the luma of the channels above black, which bounds
// them as for an in-gamut colour and is the plain luma when none is negative.
const INLINE_GLSL = `
float _la = lumAmt / 100.0;
float _ca = colAmt / 100.0;
if (_la > 0.001 || _ca > 0.001) {
  float _lc = max(luma(max(lin, 0.0)), 1e-4);
  vec3 _den = stageResult;
  float _ld = max(luma(max(_den, 0.0)), 1e-4);
  float _nl = mix(_lc, _ld, clamp(_la, 0.0, 1.0));
  vec3 _chC = lin / _lc;
  vec3 _chD = _den / _ld;
  vec3 _ch = mix(_chC, _chD, clamp(_ca, 0.0, 1.0));
  float _k = ${EXPR.lumaRatio};
  lin = ${EXPR.recombine};
}
`;

const PASS_HELPERS = `
float b3w(int d) { d = d < 0 ? -d : d; return d == 0 ? 0.375 : (d == 1 ? 0.25 : 0.0625); }
float adnKeep(float _x) { return ${EXPR.shrinkKeep}; }
float adnTent(int d) { return d == 0 ? 0.5 : 0.25; }
#if SL_PROCESS_VERSION >= 2
// How much the tools ahead multiplied the noise around a pixel. Judged on the
// light itself, short of the RAW tone curve, and over a patch, so that another
// denoiser's work on single pixels isn't taken for a gain.
float adnLift(vec2 uv) {
  vec3 _n = vec3(0.0);
  vec3 _s = vec3(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 _at = uv + vec2(float(dx), float(dy)) * 2.0 * uTexel;
      _n += readPrev(_at) / 9.0;
      _s += readSource(_at) / 9.0;
    }
  }
  float _now = luma(uApplyBaseCurve ? slUntone(_n) : _n);
  float _was = luma(uApplyBaseCurve ? slUntone(_s) : _s);
  return ${EXPR.lift};
}
#endif
`;

// ── Wavelet à trous (five scales, B3-spline detail shrinkage) ──────────────
const ATROUS_GLSL = `
    float _sc = exp2(_pass);
    vec3 _rc = sqrt(max(_ctr, 0.0));
    float _lc = luma(_ctr);
    float _r0 = sqrt(max(_lc, 1e-5));
    vec3 _S = vec3(0.0);
    vec3 _E = vec3(0.0);
    float _we = 0.0;
    float _m1 = 0.0;
    float _m2 = 0.0;
    for (int dy = -2; dy <= 2; dy++) {
      for (int dx = -2; dx <= 2; dx++) {
        vec3 _s = readPrev(vUv + vec2(float(dx), float(dy)) * _sc * uTexel);
        float _b = b3w(dx) * b3w(dy);
        _S += _s * _b;
        float _ls = luma(_s);
        float _u = ${EXPR.atrousDeviation};
        _m1 += _b * _u;
        _m2 += _b * _u * _u;
        float _dl = ${EXPR.edgeLumaDiff};
        vec3 _dv = ${EXPR.chromaDiff};
        float _dc2 = dot(_dv, _dv);
        float _ww = _b * ${EXPR.atrousColourWeight};
        _E += _s * _ww;
        _we += _ww;
      }
    }
    _E /= _we;
    float _lS = max(luma(max(_S, 0.0)), 1e-5);
    float _lD = max(luma(max(_ctr, 0.0)), 1e-5);
    float _lE = max(luma(max(_E, 0.0)), 1e-5);
    float _lz = _lS;
    float _zone = ${EXPR.zone};
    float _T = ${EXPR.atrousThreshold};
    float _a = sqrt(_lS) - _r0;
    float _e = ${EXPR.atrousSpread};
    float _kL = adnKeep(${EXPR.atrousStandOut});
    float _L = ${EXPR.atrousLuma};
    c.rgb = ${EXPR.atrousRecombine};
`;

// ── Bilateral (edge-aware, two Radius either way) ──────────────────────────
// Every pixel under the footprint is read: taps a Radius apart skipped the
// pixels between them and left a faint grid at the wider settings.
const BILATERAL_GLSL = `
    float _edge = ${EXPR.bilateralEdge};
    float _reach = ${EXPR.bilateralReach};
    float _lc = 0.0;
    for (int gy = -1; gy <= 1; gy++) {
      for (int gx = -1; gx <= 1; gx++) {
        _lc += adnTent(gx) * adnTent(gy) * luma(readPrev(vUv + vec2(float(gx), float(gy)) * uTexel));
      }
    }
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int dy = -${BILATERAL_REACH}; dy <= ${BILATERAL_REACH}; dy++) {
      for (int dx = -${BILATERAL_REACH}; dx <= ${BILATERAL_REACH}; dx++) {
        vec2 _o = vec2(float(dx), float(dy));
        if (abs(_o.x) > _reach || abs(_o.y) > _reach) continue;
        vec3 _s = readPrev(vUv + _o * uTexel);
        float _d2 = dot(_o, _o);
        float _sp = ${EXPR.bilateralSpatial};
        float _ls = luma(_s);
        float _dl = ${EXPR.edgeLumaDiff};
        float _ww = _sp * ${EXPR.bilateralRange};
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c.rgb = _w > 0.0 ? _acc / _w : _ctr;
`;

// ── Non-local means (3×3 patches, 5×5 search plus a Quality ring) ──────────
const NLM_GLSL = `
    float _h2 = ${EXPR.nlmH2};
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int sy = -${NLM_REACH}; sy <= ${NLM_REACH}; sy++) {
      for (int sx = -${NLM_REACH}; sx <= ${NLM_REACH}; sx++) {
        vec2 _off = vec2(float(sx), float(sy));
        float _r = max(abs(_off.x), abs(_off.y));
        float _ring = ${EXPR.nlmRing};
        if (_ring <= 0.0) continue;
        float _pd = 0.0;
        for (int py = -1; py <= 1; py++) {
          for (int px = -1; px <= 1; px++) {
            vec2 _p = vec2(float(px), float(py));
            vec3 _pa = readPrev(vUv + _p * uTexel);
            vec3 _pb = readPrev(vUv + (_off + _p) * uTexel);
            vec3 _dd = ${EXPR.nlmDiff};
            _pd += dot(_dd, _dd);
          }
        }
        _pd /= 9.0;
        float _ww = ${EXPR.nlmWeight};
        vec3 _s = readPrev(vUv + _off * uTexel);
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c.rgb = _w > 0.0 ? _acc / _w : _ctr;
`;

// Bilateral and non-local means take the first of the five draws; the later
// draws leave `c` as the previous draw left it. The fourth channel carries one
// over the lift from the first draw on: 1, as the input has it, is no lift, and
// it fits the [0, 1] a GPU without float targets keeps.
const PASS_GLSL = `
{
  int _alg = int(algo + 0.5);
  float _pass = float(uPassIndex);
#if SL_PROCESS_VERSION >= 2
  vec3 _ctr = c.rgb;
  if (uPassIndex == 0 && fromSource == 0) c.a = 1.0 / adnLift(vUv);
  float _lift = 1.0 / c.a;
#else
  // The first draw samples its own pixel as the three-channel pass of 1.3.0
  // did, so version 1 photos come out the same to the bit.
  vec3 _ctr = uPassIndex == 0 ? readPrev(vUv) : c.rgb;
  const float _lift = 1.0;
#endif
  if (_alg == ${ALGO_CODE.bilateral}) {
    if (uPassIndex == 0) {${BILATERAL_GLSL}    }
  } else if (_alg == ${ALGO_CODE.nlm}) {
    if (uPassIndex == 0) {${NLM_GLSL}    }
  } else if (uPassIndex < int(scales)) {${ATROUS_GLSL}  }
}
`;

// A photo that keeps the older reading draws the source over the stage's input
// first, with the lift at 1. Drawn for no other photo.
const SOURCE_GLSL = `
c = vec4(readSource(vUv), 1.0);
`;

const PASS_KNOBS = [
  KNOBS.detail,
  KNOBS.scales,
  KNOBS.shadow,
  KNOBS.highlight,
  KNOBS.radius,
  KNOBS.bilateralDetail,
  KNOBS.strength,
  KNOBS.quality,
];

// Ordered controls shown in the Detail panel per method.
export const METHOD_CONTROLS: Record<ActiveMethod, Knob[]> = {
  wavelet: [KNOBS.lumAmt, KNOBS.detail, KNOBS.colAmt, KNOBS.scales, KNOBS.shadow, KNOBS.highlight],
  bilateral: [KNOBS.lumAmt, KNOBS.colAmt, KNOBS.radius, KNOBS.bilateralDetail],
  nlm: [KNOBS.lumAmt, KNOBS.colAmt, KNOBS.strength, KNOBS.quality],
};

/** The method a saved or incoming setting names: "off" unless it is one we know. */
export function normalizeMethod(value: unknown): Method {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(METHOD_CONTROLS, value) ? (value as Method) : "off";
}

/** The method a photo's stored `algo` value names, or null when it names none. */
export function methodFromCode(value: unknown): ActiveMethod | null {
  const methods = Object.keys(ALGO_CODE) as ActiveMethod[];
  return methods.find((m) => ALGO_CODE[m] === value) ?? null;
}

export function controlsFor(value: unknown): Knob[] {
  const method = normalizeMethod(value);
  return method === "off" ? [] : METHOD_CONTROLS[method];
}

/** The stage registered while the Preference is "off". Core walks the stages
 *  in the order they were first registered, and a stage registered again under
 *  its id keeps its place, so holding the place from activation on means a
 *  method turned on mid-session sits where it would had Safelight started with
 *  it. Registered then for the first time it would come last, and last is the
 *  stage blamed when the develop program runs past the GPU's uniform limit.
 *  It renders nothing, and it is not in the noise-reduction phase, where any
 *  extension stage stands the built-in denoiser down. */
export function idleStage(): ProcessingStageContribution {
  return { id: STAGE_ID, name: "Advanced Denoise", phase: "scene-linear", glsl: "", uniforms: [] };
}

/** The processing stage with the Preference's method as its default, or null for "off". */
export function stageFor(value: unknown): ProcessingStageContribution | null {
  const method = normalizeMethod(value);
  if (method === "off") return null;
  const passUniforms = [algoUniform(method), ...PASS_KNOBS.map(uni)];
  return {
    id: STAGE_ID,
    name: "Advanced Denoise",
    phase: "noise-reduction",
    priority: 40,
    glsl: INLINE_GLSL,
    // Each uniform here is one more in the main develop program, which a busy
    // profile fills; over its limit core refuses the stage and exports lose
    // the denoise. The pass settings ride presets and Copy Settings as data
    // keys instead.
    uniforms: INLINE_UNIFORMS,
    dataKeys: passUniforms.map((u) => u.key),
    // Version 1 photos always read the source.
    reads: "current",
    readsCurrentFrom: 2,
    passes: [
      { channels: 4, glsl: SOURCE_GLSL, iterations: { key: FROM_SOURCE, max: 1 }, uniforms: [fromSource] },
      {
        channels: 4,
        glsl: PASS_GLSL,
        helpers: PASS_HELPERS,
        iterations: 5,
        uniforms: [...passUniforms, fromSource],
      },
    ],
  };
}

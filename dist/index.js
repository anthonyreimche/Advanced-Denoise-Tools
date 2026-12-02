let b = null;
function U(e) {
  b = e;
}
function i() {
  if (!b) throw new Error("[advanced-denoise] api used before activate()");
  return b;
}
function m(e, o, ...s) {
  return i().react.createElement(e, o, ...s);
}
const d = "advanced-denoise.nr", u = 6, h = 3, R = "algo", _ = { wavelet: 1, bilateral: 2, nlm: 3 }, a = {
  lumAmt: { key: "lumAmt", label: "Luminance", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  colAmt: { key: "colAmt", label: "Colour", min: 0, max: 100, step: 1, default: 0, viz: 4 },
  detail: { key: "detail", label: "Detail", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  scales: { key: "scales", label: "Scales", min: 1, max: 5, step: 1, default: 5, viz: 3 },
  shadow: { key: "shadow", label: "Shadows", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  highlight: { key: "highlight", label: "Highlights", min: 0, max: 100, step: 1, default: 0, viz: 3 },
  radius: { key: "radius", label: "Radius", min: 1, max: 3, step: 0.1, default: 2, viz: 3 },
  bilateralDetail: { key: "bilateralDetail", label: "Detail", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  strength: { key: "strength", label: "Strength", min: 0, max: 100, step: 1, default: 50, viz: 3 },
  quality: { key: "quality", label: "Quality", min: 0, max: 100, step: 1, default: 0, viz: 3 }
}, z = (e) => ({
  key: e.key,
  glslType: "float",
  default: e.default,
  range: { min: e.min, max: e.max, step: e.step },
  label: e.label
}), B = (e) => ({
  key: R,
  glslType: "float",
  default: _[e],
  range: { min: 1, max: 3, step: 1 },
  label: "Method"
}), l = {
  zone: "clamp(1.0 + (shadow / 100.0) * (1.0 - smoothstep(0.0, 0.35, _lz)) + (highlight / 100.0) * smoothstep(0.15, 0.6, _lz), 0.0, 2.0)",
  atrousThreshold: "0.1 * pow(0.06, detail / 100.0) * (_pass < 0.5 ? 0.89 : 0.2 * pow(0.47, _pass - 1.0)) * _zone",
  atrousDeviation: "sqrt(max(_ls, 1e-5)) - _r0",
  atrousSpread: "max(_m2 - _a * (2.0 * _m1 - _a), 0.0)",
  atrousStandOut: "sqrt(1.4 * _e) / max(_T, 1e-6)",
  shrinkKeep: "_x * _x / (_x * _x + 1.0)",
  atrousLuma: "_lS + (_lD - _lS) * _kL",
  chromaDiff: "sqrt(max(_s, 0.0)) - _rc - _dl",
  atrousColourWeight: "exp(-(_dl * _dl) / (2.0 * 0.06 * 0.06) - _dc2 / (2.0 * 0.08 * 0.08))",
  atrousRecombine: "_E / _lE * _L",
  edgeLumaDiff: "sqrt(max(_ls, 0.0)) - sqrt(max(_lc, 0.0))",
  bilateralReach: "floor(2.0 * radius + 0.001)",
  bilateralSpatial: "exp(-_d2 / (8.0 * radius * radius))",
  bilateralEdge: "mix(0.05, 0.011, bilateralDetail / 100.0)",
  bilateralRange: "exp(-(_dl * _dl) / (2.0 * _edge * _edge + 1e-6))",
  nlmH2: "0.00025 * pow(300.0, strength / 100.0)",
  nlmRing: "_r > 2.5 ? 0.4 * quality / 100.0 : 1.0",
  nlmDiff: "sqrt(max(_pa, 0.0)) - sqrt(max(_pb, 0.0))",
  nlmWeight: "_ring / (1.0 + (_pd / (_h2 + 1e-6)) * (_pd / (_h2 + 1e-6)))",
  lumaRatio: "min(_nl / _lc, 1.25)",
  recombine: "_ch * (_lc * _k) + _chD * (_nl - _lc * _k)"
}, G = [a.lumAmt, a.colAmt].map(z), H = `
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
  float _k = ${l.lumaRatio};
  lin = ${l.recombine};
}
`, W = `
float b3w(int d) { d = d < 0 ? -d : d; return d == 0 ? 0.375 : (d == 1 ? 0.25 : 0.0625); }
float adnKeep(float _x) { return ${l.shrinkKeep}; }
float adnTent(int d) { return d == 0 ? 0.5 : 0.25; }
`, F = `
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
        float _u = ${l.atrousDeviation};
        _m1 += _b * _u;
        _m2 += _b * _u * _u;
        float _dl = ${l.edgeLumaDiff};
        vec3 _dv = ${l.chromaDiff};
        float _dc2 = dot(_dv, _dv);
        float _ww = _b * ${l.atrousColourWeight};
        _E += _s * _ww;
        _we += _ww;
      }
    }
    _E /= _we;
    float _lS = max(luma(max(_S, 0.0)), 1e-5);
    float _lD = max(luma(max(_ctr, 0.0)), 1e-5);
    float _lE = max(luma(max(_E, 0.0)), 1e-5);
    float _lz = _lS;
    float _zone = ${l.zone};
    float _T = ${l.atrousThreshold};
    float _a = sqrt(_lS) - _r0;
    float _e = ${l.atrousSpread};
    float _kL = adnKeep(${l.atrousStandOut});
    float _L = ${l.atrousLuma};
    c = ${l.atrousRecombine};
`, V = `
    float _edge = ${l.bilateralEdge};
    float _reach = ${l.bilateralReach};
    float _lc = 0.0;
    for (int gy = -1; gy <= 1; gy++) {
      for (int gx = -1; gx <= 1; gx++) {
        _lc += adnTent(gx) * adnTent(gy) * luma(readPrev(vUv + vec2(float(gx), float(gy)) * uTexel));
      }
    }
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int dy = -${u}; dy <= ${u}; dy++) {
      for (int dx = -${u}; dx <= ${u}; dx++) {
        vec2 _o = vec2(float(dx), float(dy));
        if (abs(_o.x) > _reach || abs(_o.y) > _reach) continue;
        vec3 _s = readPrev(vUv + _o * uTexel);
        float _d2 = dot(_o, _o);
        float _sp = ${l.bilateralSpatial};
        float _ls = luma(_s);
        float _dl = ${l.edgeLumaDiff};
        float _ww = _sp * ${l.bilateralRange};
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c = _w > 0.0 ? _acc / _w : _ctr;
`, j = `
    float _h2 = ${l.nlmH2};
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int sy = -${h}; sy <= ${h}; sy++) {
      for (int sx = -${h}; sx <= ${h}; sx++) {
        vec2 _off = vec2(float(sx), float(sy));
        float _r = max(abs(_off.x), abs(_off.y));
        float _ring = ${l.nlmRing};
        if (_ring <= 0.0) continue;
        float _pd = 0.0;
        for (int py = -1; py <= 1; py++) {
          for (int px = -1; px <= 1; px++) {
            vec2 _p = vec2(float(px), float(py));
            vec3 _pa = readPrev(vUv + _p * uTexel);
            vec3 _pb = readPrev(vUv + (_off + _p) * uTexel);
            vec3 _dd = ${l.nlmDiff};
            _pd += dot(_dd, _dd);
          }
        }
        _pd /= 9.0;
        float _ww = ${l.nlmWeight};
        vec3 _s = readPrev(vUv + _off * uTexel);
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c = _w > 0.0 ? _acc / _w : _ctr;
`, Q = `
{
  int _alg = int(algo + 0.5);
  float _pass = float(uPassIndex);
  vec3 _ctr = c;
  if (_alg == ${_.bilateral}) {
    if (uPassIndex == 0) {${V}    }
  } else if (_alg == ${_.nlm}) {
    if (uPassIndex == 0) {${j}    }
  } else if (uPassIndex < int(scales)) {${F}  }
}
`, Y = [
  a.detail,
  a.scales,
  a.shadow,
  a.highlight,
  a.radius,
  a.bilateralDetail,
  a.strength,
  a.quality
], O = {
  wavelet: [a.lumAmt, a.detail, a.colAmt, a.scales, a.shadow, a.highlight],
  bilateral: [a.lumAmt, a.colAmt, a.radius, a.bilateralDetail],
  nlm: [a.lumAmt, a.colAmt, a.strength, a.quality]
};
function r(e) {
  return typeof e == "string" && Object.prototype.hasOwnProperty.call(O, e) ? e : "off";
}
function X(e) {
  return Object.keys(_).find((s) => _[s] === e) ?? null;
}
function J(e) {
  const o = r(e);
  return o === "off" ? [] : O[o];
}
function Z() {
  return { id: d, name: "Advanced Denoise", phase: "scene-linear", glsl: "", uniforms: [] };
}
function ee(e) {
  const o = r(e);
  if (o === "off") return null;
  const s = [B(o), ...Y.map(z)];
  return {
    id: d,
    name: "Advanced Denoise",
    phase: "noise-reduction",
    priority: 40,
    glsl: H,
    // Each uniform here is one more in the main develop program, which a busy
    // profile fills; over its limit core refuses the stage and exports lose
    // the denoise. The pass settings ride presets and Copy Settings as data
    // keys instead.
    uniforms: G,
    dataKeys: s.map((c) => c.key),
    passes: [
      {
        glsl: Q,
        helpers: W,
        iterations: 5,
        uniforms: s
      }
    ]
  };
}
const te = [
  { value: "wavelet", label: "Wavelet", title: "Wavelet (à trous): removes noise at five scales and keeps the detail that stands above it" },
  { value: "bilateral", label: "Bilateral", title: "Bilateral: fast edge-aware smoothing, good for heavy colour noise" },
  { value: "nlm", label: "NLM", title: "Non-local means: patch matching for the finest grain; the slowest" }
], x = "Noise Reduction", y = `${d}.${R}`;
function ae(e, o, s) {
  const c = (String(o).split(".")[1] ?? "").length;
  return Number((Math.round((e - s) / o) * o + s).toFixed(c));
}
function le() {
  const e = i().react, o = i().stores.useDevelopStore, { Slider: s } = i().components, { Section: c, Stack: P, SegmentedControl: k } = i().ui, [S, C] = e.useState(() => r(i().settings.get("method", "off")));
  e.useEffect(() => i().settings.onChange((t, n) => {
    t === "method" && C(r(n));
  }), []);
  const $ = o((t) => t.paramBag), p = o((t) => t.setDynParam), D = o((t) => t.commitEdit), N = o((t) => t.setSharpenViz);
  if (S === "off") return null;
  const v = X($[y]), f = v ?? S, q = J(f), I = (t) => {
    const n = `${d}.${t.key}`, L = $[n], K = typeof L == "number" ? L : t.default, E = t.viz;
    return m(s, {
      key: t.key,
      label: t.label,
      value: ae(K, t.step, t.min),
      min: t.min,
      max: t.max,
      step: t.step,
      defaultValue: t.default,
      onChange: (g) => {
        v || p(y, _[f]), p(n, g);
      },
      onCommit: () => D(`${x} ${t.label}`),
      onModifierPreview: E ? (g) => N(g ? E : 0) : void 0
    });
  }, M = m(k, {
    key: "method",
    size: "sm",
    value: f,
    options: te,
    onChange: (t) => {
      const n = r(t);
      n === "off" || n === f && v || (p(y, _[n]), D(`${x} Method`));
    }
  });
  return m(c, { title: x }, m(P, { gap: 2 }, M, ...q.map(I)));
}
const w = "method", A = `${d}.controls`;
function T(e, o) {
  const s = ee(o);
  e.registerProcessingStage(s ?? Z()), s ? e.registerSlot({ id: A, slot: "develop-detail", component: le }) : e.unregisterSlot(A);
}
function oe(e) {
  U(e), e.registerSettings({
    title: "Advanced Denoise",
    fields: [
      {
        key: w,
        label: "Denoise method",
        hint: "The method a photo starts with when you first denoise it. Each photo keeps its own method, which you can change under Detail ▸ Noise Reduction. 'Off' uses the built-in noise reduction for every photo instead.",
        type: "select",
        default: "off",
        options: [
          { value: "off", label: "Off (built-in)" },
          { value: "wavelet", label: "Wavelet (à trous)" },
          { value: "bilateral", label: "Bilateral" },
          { value: "nlm", label: "Non-local means" }
        ]
      }
    ]
  }), T(e, r(e.settings.get(w, "off"))), e.settings.onChange((o, s) => {
    o === w && T(e, r(s));
  });
}
function se() {
}
export {
  oe as activate,
  se as deactivate
};
//# sourceMappingURL=index.js.map

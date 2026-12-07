let S = null;
function U(e) {
  S = e;
}
function r() {
  if (!S) throw new Error("[advanced-denoise] api used before activate()");
  return S;
}
function u(e, a, ...s) {
  return r().react.createElement(e, a, ...s);
}
const m = "advanced-denoise.nr", h = 6, p = 3, P = "algo", n = { wavelet: 1, bilateral: 2, nlm: 3 }, f = { wavelet: "Wavelet", bilateral: "Bilateral", nlm: "NLM" }, l = {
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
}, C = (e) => ({
  key: e.key,
  glslType: "float",
  default: e.default,
  range: { min: e.min, max: e.max, step: e.step },
  label: e.label
}), G = (e) => ({
  key: P,
  glslType: "float",
  default: n[e],
  range: { min: 1, max: 3, step: 1 },
  label: "Method",
  display: { options: Object.keys(n).map((a) => ({ value: n[a], label: f[a] })) }
}), o = {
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
}, W = [l.lumAmt, l.colAmt].map(C), F = `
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
  float _k = ${o.lumaRatio};
  lin = ${o.recombine};
}
`, j = `
float b3w(int d) { d = d < 0 ? -d : d; return d == 0 ? 0.375 : (d == 1 ? 0.25 : 0.0625); }
float adnKeep(float _x) { return ${o.shrinkKeep}; }
float adnTent(int d) { return d == 0 ? 0.5 : 0.25; }
`, V = `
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
        float _u = ${o.atrousDeviation};
        _m1 += _b * _u;
        _m2 += _b * _u * _u;
        float _dl = ${o.edgeLumaDiff};
        vec3 _dv = ${o.chromaDiff};
        float _dc2 = dot(_dv, _dv);
        float _ww = _b * ${o.atrousColourWeight};
        _E += _s * _ww;
        _we += _ww;
      }
    }
    _E /= _we;
    float _lS = max(luma(max(_S, 0.0)), 1e-5);
    float _lD = max(luma(max(_ctr, 0.0)), 1e-5);
    float _lE = max(luma(max(_E, 0.0)), 1e-5);
    float _lz = _lS;
    float _zone = ${o.zone};
    float _T = ${o.atrousThreshold};
    float _a = sqrt(_lS) - _r0;
    float _e = ${o.atrousSpread};
    float _kL = adnKeep(${o.atrousStandOut});
    float _L = ${o.atrousLuma};
    c = ${o.atrousRecombine};
`, Q = `
    float _edge = ${o.bilateralEdge};
    float _reach = ${o.bilateralReach};
    float _lc = 0.0;
    for (int gy = -1; gy <= 1; gy++) {
      for (int gx = -1; gx <= 1; gx++) {
        _lc += adnTent(gx) * adnTent(gy) * luma(readPrev(vUv + vec2(float(gx), float(gy)) * uTexel));
      }
    }
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int dy = -${h}; dy <= ${h}; dy++) {
      for (int dx = -${h}; dx <= ${h}; dx++) {
        vec2 _o = vec2(float(dx), float(dy));
        if (abs(_o.x) > _reach || abs(_o.y) > _reach) continue;
        vec3 _s = readPrev(vUv + _o * uTexel);
        float _d2 = dot(_o, _o);
        float _sp = ${o.bilateralSpatial};
        float _ls = luma(_s);
        float _dl = ${o.edgeLumaDiff};
        float _ww = _sp * ${o.bilateralRange};
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c = _w > 0.0 ? _acc / _w : _ctr;
`, Y = `
    float _h2 = ${o.nlmH2};
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int sy = -${p}; sy <= ${p}; sy++) {
      for (int sx = -${p}; sx <= ${p}; sx++) {
        vec2 _off = vec2(float(sx), float(sy));
        float _r = max(abs(_off.x), abs(_off.y));
        float _ring = ${o.nlmRing};
        if (_ring <= 0.0) continue;
        float _pd = 0.0;
        for (int py = -1; py <= 1; py++) {
          for (int px = -1; px <= 1; px++) {
            vec2 _p = vec2(float(px), float(py));
            vec3 _pa = readPrev(vUv + _p * uTexel);
            vec3 _pb = readPrev(vUv + (_off + _p) * uTexel);
            vec3 _dd = ${o.nlmDiff};
            _pd += dot(_dd, _dd);
          }
        }
        _pd /= 9.0;
        float _ww = ${o.nlmWeight};
        vec3 _s = readPrev(vUv + _off * uTexel);
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c = _w > 0.0 ? _acc / _w : _ctr;
`, X = `
{
  int _alg = int(algo + 0.5);
  float _pass = float(uPassIndex);
  vec3 _ctr = c;
  if (_alg == ${n.bilateral}) {
    if (uPassIndex == 0) {${Q}    }
  } else if (_alg == ${n.nlm}) {
    if (uPassIndex == 0) {${Y}    }
  } else if (uPassIndex < int(scales)) {${V}  }
}
`, J = [
  l.detail,
  l.scales,
  l.shadow,
  l.highlight,
  l.radius,
  l.bilateralDetail,
  l.strength,
  l.quality
], N = {
  wavelet: [l.lumAmt, l.detail, l.colAmt, l.scales, l.shadow, l.highlight],
  bilateral: [l.lumAmt, l.colAmt, l.radius, l.bilateralDetail],
  nlm: [l.lumAmt, l.colAmt, l.strength, l.quality]
};
function _(e) {
  return typeof e == "string" && Object.prototype.hasOwnProperty.call(N, e) ? e : "off";
}
function Z(e) {
  return Object.keys(n).find((s) => n[s] === e) ?? null;
}
function ee(e) {
  const a = _(e);
  return a === "off" ? [] : N[a];
}
function te() {
  return { id: m, name: "Advanced Denoise", phase: "scene-linear", glsl: "", uniforms: [] };
}
function ae(e) {
  const a = _(e);
  if (a === "off") return null;
  const s = [G(a), ...J.map(C)];
  return {
    id: m,
    name: "Advanced Denoise",
    phase: "noise-reduction",
    priority: 40,
    glsl: F,
    // Each uniform here is one more in the main develop program, which a busy
    // profile fills; over its limit core refuses the stage and exports lose
    // the denoise. The pass settings ride presets and Copy Settings as data
    // keys instead.
    uniforms: W,
    dataKeys: s.map((c) => c.key),
    passes: [
      {
        glsl: X,
        helpers: j,
        iterations: 5,
        uniforms: s
      }
    ]
  };
}
const le = [
  { value: "wavelet", label: f.wavelet, title: "Wavelet (à trous): removes noise at five scales and keeps the detail that stands above it" },
  { value: "bilateral", label: f.bilateral, title: "Bilateral: fast edge-aware smoothing, good for heavy colour noise" },
  { value: "nlm", label: f.nlm, title: "Non-local means: patch matching for the finest grain; the slowest" }
], y = "Noise Reduction", w = `${m}.${P}`;
function O(e, a, s) {
  const c = (String(a).split(".")[1] ?? "").length;
  return Number((Math.round((e - s) / a) * a + s).toFixed(c));
}
function oe() {
  const e = r().react, a = r().stores.useDevelopStore, { Slider: s } = r().components, { Section: c, Stack: q, SegmentedControl: k } = r().ui, [$, I] = e.useState(() => _(r().settings.get("method", "off")));
  e.useEffect(() => r().settings.onChange((t, i) => {
    t === "method" && I(_(i));
  }), []);
  const D = a((t) => t.paramBag), v = a((t) => t.setDynParam), L = a((t) => t.commitEdit), M = a((t) => t.setSharpenViz);
  if ($ === "off") return null;
  const g = Z(D[w]), d = g ?? $, B = ee(d), H = (t) => {
    const i = `${m}.${t.key}`, E = D[i], A = typeof E == "number" ? E : t.default, T = t.viz;
    return u(s, {
      key: t.key,
      label: t.label,
      value: O(A, t.step, t.min),
      min: t.min,
      max: t.max,
      step: t.step,
      defaultValue: t.default,
      onChange: (x) => {
        g || v(w, n[d]), v(i, x);
      },
      onCommit: () => L(`${y} ${t.label}`, { detail: `${f[d]} · ${t.label} ${O(A, t.step, t.min)}` }),
      onModifierPreview: T ? (x) => M(x ? T : 0) : void 0
    });
  }, K = u(k, {
    key: "method",
    size: "sm",
    value: d,
    options: le,
    onChange: (t) => {
      const i = _(t);
      i === "off" || i === d && g || (v(w, n[i]), L(`${y} Method`));
    }
  });
  return u(c, { title: y }, u(q, { gap: 2 }, K, ...B.map(H)));
}
const b = "method", R = `${m}.controls`;
function z(e, a) {
  const s = ae(a);
  e.registerProcessingStage(s ?? te()), s ? e.registerSlot({ id: R, slot: "develop-detail", component: oe }) : e.unregisterSlot(R);
}
function se(e) {
  U(e), e.registerSettings({
    title: "Advanced Denoise",
    fields: [
      {
        key: b,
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
  }), z(e, _(e.settings.get(b, "off"))), e.settings.onChange((a, s) => {
    a === b && z(e, _(s));
  });
}
function ne() {
}
export {
  se as activate,
  ne as deactivate
};
//# sourceMappingURL=index.js.map

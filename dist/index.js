let $ = null;
function G(e) {
  $ = e;
}
function r() {
  if (!$) throw new Error("[advanced-denoise] api used before activate()");
  return $;
}
function h(e, a, ...s) {
  return r().react.createElement(e, a, ...s);
}
const m = "advanced-denoise.nr", p = 6, v = 3, C = "algo", n = { wavelet: 1, bilateral: 2, nlm: 3 }, f = { wavelet: "Wavelet", bilateral: "Bilateral", nlm: "NLM" }, l = {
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
}, N = (e) => ({
  key: e.key,
  glslType: "float",
  default: e.default,
  range: { min: e.min, max: e.max, step: e.step },
  label: e.label
}), W = (e) => ({
  key: C,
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
}, F = [l.lumAmt, l.colAmt].map(N), j = `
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
`, V = `
float b3w(int d) { d = d < 0 ? -d : d; return d == 0 ? 0.375 : (d == 1 ? 0.25 : 0.0625); }
float adnKeep(float _x) { return ${o.shrinkKeep}; }
float adnTent(int d) { return d == 0 ? 0.5 : 0.25; }
`, Q = `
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
`, Y = `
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
    for (int dy = -${p}; dy <= ${p}; dy++) {
      for (int dx = -${p}; dx <= ${p}; dx++) {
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
`, X = `
    float _h2 = ${o.nlmH2};
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int sy = -${v}; sy <= ${v}; sy++) {
      for (int sx = -${v}; sx <= ${v}; sx++) {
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
`, J = `
{
  int _alg = int(algo + 0.5);
  float _pass = float(uPassIndex);
  vec3 _ctr = c;
  if (_alg == ${n.bilateral}) {
    if (uPassIndex == 0) {${Y}    }
  } else if (_alg == ${n.nlm}) {
    if (uPassIndex == 0) {${X}    }
  } else if (uPassIndex < int(scales)) {${Q}  }
}
`, Z = [
  l.detail,
  l.scales,
  l.shadow,
  l.highlight,
  l.radius,
  l.bilateralDetail,
  l.strength,
  l.quality
], q = {
  wavelet: [l.lumAmt, l.detail, l.colAmt, l.scales, l.shadow, l.highlight],
  bilateral: [l.lumAmt, l.colAmt, l.radius, l.bilateralDetail],
  nlm: [l.lumAmt, l.colAmt, l.strength, l.quality]
};
function _(e) {
  return typeof e == "string" && Object.prototype.hasOwnProperty.call(q, e) ? e : "off";
}
function ee(e) {
  return Object.keys(n).find((s) => n[s] === e) ?? null;
}
function te(e) {
  const a = _(e);
  return a === "off" ? [] : q[a];
}
function ae() {
  return { id: m, name: "Advanced Denoise", phase: "scene-linear", glsl: "", uniforms: [] };
}
function le(e) {
  const a = _(e);
  if (a === "off") return null;
  const s = [W(a), ...Z.map(N)];
  return {
    id: m,
    name: "Advanced Denoise",
    phase: "noise-reduction",
    priority: 40,
    glsl: j,
    // Each uniform here is one more in the main develop program, which a busy
    // profile fills; over its limit core refuses the stage and exports lose
    // the denoise. The pass settings ride presets and Copy Settings as data
    // keys instead.
    uniforms: F,
    dataKeys: s.map((c) => c.key),
    passes: [
      {
        glsl: J,
        helpers: V,
        iterations: 5,
        uniforms: s
      }
    ]
  };
}
const oe = [
  { value: "wavelet", label: f.wavelet, title: "Wavelet (à trous): removes noise at five scales and keeps the detail that stands above it" },
  { value: "bilateral", label: f.bilateral, title: "Bilateral: fast edge-aware smoothing, good for heavy colour noise" },
  { value: "nlm", label: f.nlm, title: "Non-local means: patch matching for the finest grain; the slowest" }
], w = "Noise Reduction", b = `${m}.${C}`;
function R(e, a, s) {
  const c = (String(a).split(".")[1] ?? "").length;
  return Number((Math.round((e - s) / a) * a + s).toFixed(c));
}
function se() {
  const e = r().react, a = r().stores.useDevelopStore, { Slider: s } = r().components, { Section: c, Stack: k, SegmentedControl: I } = r().ui, u = r().i18n.useT(), [D, M] = e.useState(() => _(r().settings.get("method", "off")));
  e.useEffect(() => r().settings.onChange((t, i) => {
    t === "method" && M(_(i));
  }), []);
  const L = a((t) => t.paramBag), g = a((t) => t.setDynParam), E = a((t) => t.commitEdit), B = a((t) => t.setSharpenViz);
  if (D === "off") return null;
  const x = ee(L[b]), d = x ?? D, H = te(d), K = (t) => {
    const i = `${m}.${t.key}`, A = L[i], T = typeof A == "number" ? A : t.default, O = t.viz;
    return h(s, {
      key: t.key,
      label: u(t.label),
      value: R(T, t.step, t.min),
      min: t.min,
      max: t.max,
      step: t.step,
      defaultValue: t.default,
      onChange: (y) => {
        x || g(b, n[d]), g(i, y);
      },
      onCommit: () => E(`${w} ${t.label}`, { detail: `${f[d]} · ${t.label} ${R(T, t.step, t.min)}` }),
      onModifierPreview: O ? (y) => B(y ? O : 0) : void 0
    });
  }, U = h(I, {
    key: "method",
    size: "sm",
    value: d,
    options: oe.map((t) => ({ value: t.value, label: u(t.label), title: u(t.title) })),
    onChange: (t) => {
      const i = _(t);
      i === "off" || i === d && x || (g(b, n[i]), E(`${w} Method`));
    }
  });
  return h(c, { title: u(w) }, h(k, { gap: 2 }, U, ...H.map(K)));
}
const S = "method", z = `${m}.controls`;
function P(e, a) {
  const s = le(a);
  e.registerProcessingStage(s ?? ae()), s ? e.registerSlot({ id: z, slot: "develop-detail", component: se }) : e.unregisterSlot(z);
}
function ne(e) {
  G(e), e.registerSettings({
    title: "Advanced Denoise",
    fields: [
      {
        key: S,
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
  }), P(e, _(e.settings.get(S, "off"))), e.settings.onChange((a, s) => {
    a === S && P(e, _(s));
  });
}
function ie() {
}
export {
  ne as activate,
  ie as deactivate
};
//# sourceMappingURL=index.js.map

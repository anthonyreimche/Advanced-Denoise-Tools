let I = null;
function le(e) {
  I = e;
}
function s() {
  if (!I) throw new Error("[advanced-denoise] api used before activate()");
  return I;
}
function S(e, t, ...a) {
  return s().react.createElement(e, t, ...a);
}
const g = "advanced-denoise.nr", E = 6, L = 3, W = "algo", c = { wavelet: 1, bilateral: 2, nlm: 3 }, $ = "fromSource", b = { wavelet: "Wavelet", bilateral: "Bilateral", nlm: "NLM" }, l = {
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
}, V = (e) => ({
  key: e.key,
  glslType: "float",
  default: e.default,
  range: { min: e.min, max: e.max, step: e.step },
  label: e.label
}), q = { key: $, glslType: "int", default: 0, computed: !0 }, ne = (e) => ({
  key: W,
  glslType: "float",
  default: c[e],
  range: { min: 1, max: 3, step: 1 },
  label: "Method",
  display: { options: Object.keys(c).map((t) => ({ value: c[t], label: b[t] })) }
}), n = {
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
  recombine: "_ch * (_lc * _k) + _chD * (_nl - _lc * _k)"
}, se = [l.lumAmt, l.colAmt].map(V), ie = `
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
  float _k = ${n.lumaRatio};
  lin = ${n.recombine};
}
`, re = `
float b3w(int d) { d = d < 0 ? -d : d; return d == 0 ? 0.375 : (d == 1 ? 0.25 : 0.0625); }
float adnKeep(float _x) { return ${n.shrinkKeep}; }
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
  return ${n.lift};
}
#endif
`, ce = `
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
        float _u = ${n.atrousDeviation};
        _m1 += _b * _u;
        _m2 += _b * _u * _u;
        float _dl = ${n.edgeLumaDiff};
        vec3 _dv = ${n.chromaDiff};
        float _dc2 = dot(_dv, _dv);
        float _ww = _b * ${n.atrousColourWeight};
        _E += _s * _ww;
        _we += _ww;
      }
    }
    _E /= _we;
    float _lS = max(luma(max(_S, 0.0)), 1e-5);
    float _lD = max(luma(max(_ctr, 0.0)), 1e-5);
    float _lE = max(luma(max(_E, 0.0)), 1e-5);
    float _lz = _lS;
    float _zone = ${n.zone};
    float _T = ${n.atrousThreshold};
    float _a = sqrt(_lS) - _r0;
    float _e = ${n.atrousSpread};
    float _kL = adnKeep(${n.atrousStandOut});
    float _L = ${n.atrousLuma};
    c.rgb = ${n.atrousRecombine};
`, de = `
    float _edge = ${n.bilateralEdge};
    float _reach = ${n.bilateralReach};
    float _lc = 0.0;
    for (int gy = -1; gy <= 1; gy++) {
      for (int gx = -1; gx <= 1; gx++) {
        _lc += adnTent(gx) * adnTent(gy) * luma(readPrev(vUv + vec2(float(gx), float(gy)) * uTexel));
      }
    }
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int dy = -${E}; dy <= ${E}; dy++) {
      for (int dx = -${E}; dx <= ${E}; dx++) {
        vec2 _o = vec2(float(dx), float(dy));
        if (abs(_o.x) > _reach || abs(_o.y) > _reach) continue;
        vec3 _s = readPrev(vUv + _o * uTexel);
        float _d2 = dot(_o, _o);
        float _sp = ${n.bilateralSpatial};
        float _ls = luma(_s);
        float _dl = ${n.edgeLumaDiff};
        float _ww = _sp * ${n.bilateralRange};
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c.rgb = _w > 0.0 ? _acc / _w : _ctr;
`, fe = `
    float _h2 = ${n.nlmH2};
    vec3 _acc = vec3(0.0);
    float _w = 0.0;
    for (int sy = -${L}; sy <= ${L}; sy++) {
      for (int sx = -${L}; sx <= ${L}; sx++) {
        vec2 _off = vec2(float(sx), float(sy));
        float _r = max(abs(_off.x), abs(_off.y));
        float _ring = ${n.nlmRing};
        if (_ring <= 0.0) continue;
        float _pd = 0.0;
        for (int py = -1; py <= 1; py++) {
          for (int px = -1; px <= 1; px++) {
            vec2 _p = vec2(float(px), float(py));
            vec3 _pa = readPrev(vUv + _p * uTexel);
            vec3 _pb = readPrev(vUv + (_off + _p) * uTexel);
            vec3 _dd = ${n.nlmDiff};
            _pd += dot(_dd, _dd);
          }
        }
        _pd /= 9.0;
        float _ww = ${n.nlmWeight};
        vec3 _s = readPrev(vUv + _off * uTexel);
        _acc += _s * _ww;
        _w += _ww;
      }
    }
    c.rgb = _w > 0.0 ? _acc / _w : _ctr;
`, ue = `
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
  if (_alg == ${c.bilateral}) {
    if (uPassIndex == 0) {${de}    }
  } else if (_alg == ${c.nlm}) {
    if (uPassIndex == 0) {${fe}    }
  } else if (uPassIndex < int(scales)) {${ce}  }
}
`, _e = `
c = vec4(readSource(vUv), 1.0);
`, me = [
  l.detail,
  l.scales,
  l.shadow,
  l.highlight,
  l.radius,
  l.bilateralDetail,
  l.strength,
  l.quality
], Y = {
  wavelet: [l.lumAmt, l.detail, l.colAmt, l.scales, l.shadow, l.highlight],
  bilateral: [l.lumAmt, l.colAmt, l.radius, l.bilateralDetail],
  nlm: [l.lumAmt, l.colAmt, l.strength, l.quality]
};
function h(e) {
  return typeof e == "string" && Object.prototype.hasOwnProperty.call(Y, e) ? e : "off";
}
function he(e) {
  return Object.keys(c).find((a) => c[a] === e) ?? null;
}
function pe(e) {
  const t = h(e);
  return t === "off" ? [] : Y[t];
}
function ge() {
  return { id: g, name: "Advanced Denoise", phase: "scene-linear", glsl: "", uniforms: [] };
}
function ve(e) {
  const t = h(e);
  if (t === "off") return null;
  const a = [ne(t), ...me.map(V)];
  return {
    id: g,
    name: "Advanced Denoise",
    phase: "noise-reduction",
    priority: 40,
    glsl: ie,
    // Each uniform here is one more in the main develop program, which a busy
    // profile fills; over its limit core refuses the stage and exports lose
    // the denoise. The pass settings ride presets and Copy Settings as data
    // keys instead.
    uniforms: se,
    dataKeys: a.map((i) => i.key),
    // Version 1 photos always read the source.
    reads: "current",
    readsCurrentFrom: 2,
    passes: [
      { channels: 4, glsl: _e, iterations: { key: $, max: 1 }, uniforms: [q] },
      {
        channels: 4,
        glsl: ue,
        helpers: re,
        iterations: 5,
        uniforms: [...a, q]
      }
    ]
  };
}
const p = `${g}.${$}`, xe = "Noise Reduction Update", ye = "Reset", B = [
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
  "film-negative.invert.stock"
], Se = "capture-sharpening.sharpen.on", j = (e) => e === !0 || typeof e == "number" && e !== 0, D = (e) => [l.lumAmt, l.colAmt].some((t) => j(e[`${g}.${t.key}`]));
function we(e, { raw: t, defaultOf: a }) {
  return (t ? [...B, Se] : B).some((d) => j(e[d] ?? a(d)));
}
function Q(e, t, a) {
  const { since: i, updateProcessing: d } = a;
  return e.slice(0, (e[t] ? t : e.length - 1) + 1).reduce((_, { label: r, timestamp: m, params: A, paramBag: f = {} }) => {
    if (m >= i && (r === ye || r === d)) return !1;
    const x = f[p];
    return typeof x == "number" ? x === 1 : _ || m < i && (A.processVersion ?? 1) >= 2 && D(f) && we(f, a);
  }, !1);
}
const C = "readsPhotoSince", J = (e) => ({
  since: s().settings.get(C, 0),
  updateProcessing: s().develop.labels.updateProcessing,
  raw: e !== void 0 && s().library.isRawName(e),
  defaultOf: (t) => {
    var a;
    return (a = s().params.get(t)) == null ? void 0 : a.default;
  }
});
function K() {
  const { photoId: e, history: t, historyIndex: a, paramBag: i, setDynParams: d } = s().stores.useDevelopStore.getState();
  if (!e) return;
  const v = s().stores.useCatalogStore.getState().photos.find((m) => m.id === e), _ = Q(t, a, J(v == null ? void 0 : v.filename)) ? 1 : 0, r = i[p];
  r === _ || r === void 0 && !_ && !D(i) || d({ [p]: _ });
}
function be() {
  s().settings.get(C, 0) || s().settings.set(C, Date.now());
}
function Ee() {
  const e = s().stores.useDevelopStore.subscribe((t, a) => {
    (t.photoId !== a.photoId || t.history !== a.history || t.historyIndex !== a.historyIndex || t.paramBag[p] !== a.paramBag[p]) && K();
  });
  return K(), e;
}
async function Le({ photo: e, paramBag: t }) {
  if (!D(t)) return null;
  const a = await s().catalog.getEditState(e.id);
  return { [$]: Q((a == null ? void 0 : a.stack) ?? [], (a == null ? void 0 : a.currentIndex) ?? -1, J(e.filename)) ? 1 : 0 };
}
async function $e() {
  const { photoId: e, commitEdit: t } = s().stores.useDevelopStore.getState();
  e && (await t("Edit"), s().stores.useDevelopStore.getState().photoId === e && await s().catalog.applyBagPatch(e, { [p]: 0 }, xe));
}
const De = [
  { value: "wavelet", label: b.wavelet, title: "Wavelet (à trous): removes noise at five scales and keeps the detail that stands above it" },
  { value: "bilateral", label: b.bilateral, title: "Bilateral: fast edge-aware smoothing, good for heavy colour noise" },
  { value: "nlm", label: b.nlm, title: "Non-local means: patch matching for the finest grain; the slowest" }
], T = "Noise Reduction", P = `${g}.${W}`;
function H(e, t, a) {
  const i = (String(t).split(".")[1] ?? "").length;
  return Number((Math.round((e - a) / t) * t + a).toFixed(i));
}
function Ae() {
  const e = s().react, t = s().stores.useDevelopStore, { Slider: a } = s().components, { Button: i, Section: d, Stack: v, SegmentedControl: _ } = s().ui, r = s().i18n.useT(), [m, A] = e.useState(() => h(s().settings.get("method", "off")));
  e.useEffect(() => s().settings.onChange((o, u) => {
    o === "method" && A(h(u));
  }), []);
  const f = t((o) => o.paramBag), x = t((o) => o.setDynParam), z = t((o) => o.commitEdit), Z = t((o) => o.setSharpenViz);
  if (m === "off") return null;
  const O = he(f[P]), y = O ?? m, ee = pe(y), te = (o) => {
    const u = `${g}.${o.key}`, U = f[u], N = typeof U == "number" ? U : o.default, M = o.viz;
    return S(a, {
      key: o.key,
      label: r(o.label),
      value: H(N, o.step, o.min),
      min: o.min,
      max: o.max,
      step: o.step,
      defaultValue: o.default,
      onChange: (R) => {
        O || x(P, c[y]), x(u, R);
      },
      onCommit: () => z(`${T} ${o.label}`, { detail: `${b[y]} · ${o.label} ${H(N, o.step, o.min)}` }),
      onModifierPreview: M ? (R) => Z(R ? M : 0) : void 0
    });
  }, ae = S(_, {
    key: "method",
    size: "sm",
    value: y,
    options: De.map((o) => ({ value: o.value, label: r(o.label), title: r(o.title) })),
    onChange: (o) => {
      const u = h(o);
      u === "off" || u === y && O || (x(P, c[u]), z(`${T} Method`));
    }
  }), oe = f[p] === 1 && D(f) ? S(
    i,
    {
      key: "update",
      variant: "ghost",
      size: "sm",
      full: !0,
      onClick: () => void $e(),
      title: r(
        "This photo's noise reduction is worked out from the photo before tools such as Lens Correction, Flat Field & Dark Frame or RAW Denoise, as before version 1.4.0, so it undoes part of what they did. Update it to keep all of their work. Its look can change. Undo puts it back."
      )
    },
    r("Update noise reduction")
  ) : null;
  return S(d, { title: r(T) }, S(v, { gap: 2 }, ae, ...ee.map(te), oe));
}
const k = "method", F = `${g}.controls`;
let w = null;
function X() {
  w == null || w(), w = null;
}
function G(e, t) {
  const a = ve(t);
  e.registerProcessingStage(a ? { ...a, computeUniforms: Le } : ge()), a ? (e.registerSlot({ id: F, slot: "develop-detail", component: Ae }), w ?? (w = Ee())) : (e.unregisterSlot(F), X());
}
function Oe(e) {
  le(e), be(), e.registerSettings({
    title: "Advanced Denoise",
    fields: [
      {
        key: k,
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
  }), G(e, h(e.settings.get(k, "off"))), e.settings.onChange((t, a) => {
    t === k && G(e, h(a));
  });
}
function Re() {
  X();
}
export {
  Oe as activate,
  Re as deactivate
};
//# sourceMappingURL=index.js.map

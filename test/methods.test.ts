// The pure method helpers: a saved or incoming method the extension doesn't
// know falls back to the default, "off", instead of throwing in the panel or
// quietly running another method.
// Run: node --experimental-strip-types --test test/*.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ALGO_CODE, ALGO_KEY, EXPR, FROM_SOURCE, KNOBS, METHOD_CONTROLS, controlsFor, methodFromCode, normalizeMethod, stageFor } from "../src/methods.ts";

/** Matches `name` as a whole GLSL identifier. */
const names = (name: string) => new RegExp(`\\b${name}\\b`);

describe("controlsFor", () => {
  it("lists each method's knobs", () => {
    assert.equal(controlsFor("wavelet"), METHOD_CONTROLS.wavelet);
    assert.equal(controlsFor("bilateral"), METHOD_CONTROLS.bilateral);
    assert.equal(controlsFor("nlm"), METHOD_CONTROLS.nlm);
  });

  it("has none for off", () => {
    assert.deepEqual(controlsFor("off"), []);
  });

  it("has none for a method it doesn't know", () => {
    assert.deepEqual(controlsFor("gaussian"), []);
    assert.deepEqual(controlsFor(undefined), []);
    assert.deepEqual(controlsFor(null), []);
  });
});

describe("stageFor", () => {
  it("builds one five-draw pass for each known method, behind the one older edits draw the source with", () => {
    for (const method of ["wavelet", "bilateral", "nlm"]) {
      const passes = stageFor(method)?.passes ?? [];
      assert.deepEqual(passes.map((p) => p.iterations), [{ key: FROM_SOURCE, max: 1 }, 5], method);
    }
  });

  // Made from the source, the result would put back what a lens's vignetting
  // correction, a flat field or another denoiser did ahead of it.
  it("denoises the photo as the tools ahead of it leave it", () => {
    const stage = stageFor("wavelet");
    assert.equal(stage?.reads, "current");
    assert.equal(stage?.readsCurrentFrom, 2);
  });

  it("stores which reading a photo takes as a value worked out for it, never as an edit", () => {
    for (const pass of stageFor("wavelet")?.passes ?? []) {
      assert.equal(pass.uniforms?.find((u) => u.key === FROM_SOURCE)?.computed, true);
    }
    assert.ok(!stageFor("wavelet")?.dataKeys?.some((key) => key === FROM_SOURCE));
  });

  it("renders a photo by the method it stores, whatever the Preference", () => {
    const passes = ["wavelet", "bilateral", "nlm"].map((m) => stageFor(m)?.passes?.[1]);
    assert.equal(passes[0]?.glsl, passes[1]?.glsl);
    assert.equal(passes[0]?.glsl, passes[2]?.glsl);
  });

  // Every float the main develop program declares counts against the GPU's
  // uniform limit, which a busy profile reaches; over it, core refuses the
  // stage and exports drop the denoise. So the stage declares only what its
  // blend reads, and the pass settings ride along as data keys.
  it("adds only the blend's own settings to the main develop program", () => {
    const stage = stageFor("wavelet");
    const keys = (stage?.uniforms ?? []).map((u) => u.key);
    assert.deepEqual(keys, ["lumAmt", "colAmt"]);
    for (const key of keys) assert.ok(names(key).test(stage?.glsl ?? ""), key);
  });

  it("lets presets carry every setting, the method included", () => {
    const stage = stageFor("wavelet");
    const own = (stage?.uniforms ?? []).map((u) => u.key);
    const data = stage?.dataKeys ?? [];
    assert.equal(new Set([...own, ...data]).size, own.length + data.length);
    for (const key of [ALGO_KEY, ...Object.keys(KNOBS)]) assert.ok(own.includes(key) || data.includes(key), key);
  });

  it("carries exactly the pass settings as data keys", () => {
    const stage = stageFor("nlm");
    const pass = (stage?.passes?.[1].uniforms ?? []).map((u) => u.key).filter((key) => key !== FROM_SOURCE);
    assert.ok(pass.length > 0);
    assert.deepEqual([...(stage?.dataKeys ?? [])].sort(), [...pass].sort());
  });

  it("keeps the blend free of the pass settings' names, which the host rewrites", () => {
    const glsl = stageFor("wavelet")?.glsl ?? "";
    for (const u of stageFor("wavelet")?.passes?.[1].uniforms ?? []) assert.ok(!names(u.key).test(glsl), u.key);
  });

  // Shadows and Highlights are Wavelet controls; Bilateral and Non-local means
  // show neither, so nothing they render may depend on them.
  it("reads Shadows and Highlights in the wavelet pass only", () => {
    const stage = stageFor("nlm");
    assert.ok(!/\b(shadow|highlight)\b/.test(stage?.glsl ?? ""));
    const pass = stage?.passes?.[1].glsl ?? "";
    const wavelet = pass.indexOf("else if (uPassIndex < int(scales))");
    assert.ok(wavelet > 0);
    assert.ok(!/\b(shadow|highlight)\b/.test(pass.slice(0, wavelet)), "bilateral and non-local means branches");
    assert.ok(names("shadow").test(pass.slice(wavelet)) && names("highlight").test(pass.slice(wavelet)));
  });

  it("uses the Preference's method for photos that store none", () => {
    for (const method of ["wavelet", "bilateral", "nlm"] as const) {
      const algo = stageFor(method)?.passes?.[1].uniforms?.find((u) => u.key === ALGO_KEY);
      assert.equal(algo?.default, ALGO_CODE[method], method);
    }
  });

  it("builds nothing for off", () => {
    assert.equal(stageFor("off"), null);
  });

  it("builds nothing for a method it doesn't know, rather than non-local means", () => {
    assert.equal(stageFor("gaussian"), null);
    assert.equal(stageFor(42), null);
    assert.equal(stageFor(undefined), null);
  });
});

describe("the method's display", () => {
  it("names the stored codes as the panel's buttons do", () => {
    for (const method of ["wavelet", "bilateral", "nlm"] as const) {
      const algo = stageFor(method)?.passes?.[1].uniforms?.find((u) => u.key === ALGO_KEY);
      assert.deepEqual(algo?.display?.options, [
        { value: 1, label: "Wavelet" },
        { value: 2, label: "Bilateral" },
        { value: 3, label: "NLM" },
      ]);
    }
  });
});

describe("normalizeMethod", () => {
  it("keeps a known method and defaults the rest to off", () => {
    assert.equal(normalizeMethod("bilateral"), "bilateral");
    assert.equal(normalizeMethod("off"), "off");
    assert.equal(normalizeMethod("gaussian"), "off");
    assert.equal(normalizeMethod(undefined), "off");
    assert.equal(normalizeMethod("toString"), "off");
  });
});

describe("methodFromCode", () => {
  it("reads a stored method code and ignores anything else", () => {
    assert.equal(methodFromCode(ALGO_CODE.wavelet), "wavelet");
    assert.equal(methodFromCode(ALGO_CODE.bilateral), "bilateral");
    assert.equal(methodFromCode(ALGO_CODE.nlm), "nlm");
    assert.equal(methodFromCode(0), null);
    assert.equal(methodFromCode(7), null);
    assert.equal(methodFromCode("nlm"), null);
    assert.equal(methodFromCode(undefined), null);
  });
});

// dataKeys, which carries the pass settings in presets, needs Safelight 3.2.8.
describe("manifest", () => {
  it("asks for the Safelight that carries the pass settings in presets", () => {
    const manifest = JSON.parse(readFileSync(new URL("../safelight.json", import.meta.url), "utf8")) as { minAppVersion: string };
    const [major, minor, patch] = manifest.minAppVersion.split(".").map(Number);
    assert.ok(major * 1e6 + minor * 1e3 + patch >= 3002008, manifest.minAppVersion);
  });
});

describe("METHOD_CONTROLS", () => {
  // Wavelet's Detail sets a threshold and Bilateral's an edge range: one value
  // can't mean both, so switching a photo's method mustn't carry one over as
  // the other.
  it("gives Bilateral's Detail a setting of its own, apart from Wavelet's", () => {
    const wavelet = new Set(METHOD_CONTROLS.wavelet.map((k) => k.key));
    assert.deepEqual(METHOD_CONTROLS.bilateral.filter((k) => wavelet.has(k.key)).map((k) => k.key), ["lumAmt", "colAmt"]);
    const detail = METHOD_CONTROLS.bilateral.find((k) => k.label === "Detail");
    assert.ok(detail && names(detail.key).test(EXPR.bilateralEdge), detail?.key);
  });
});

describe("KNOBS", () => {
  it("starts Non-local means Strength mid-range", () => {
    assert.equal(KNOBS.strength.default, 50);
  });
});

// The Preference over a stand-in host whose stage list keeps core's order: a
// stage takes its place when first registered, keeps it when registered again
// under the same id, and loses it when unregistered.
// Run: npm test

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activate } from "../src/index.ts";
import { STAGE_ID } from "../src/methods.ts";
import type { ProcessingStageContribution, SafelightAPI } from "../src/safelight.d.ts";

function host(method: string) {
  let stages: Record<string, ProcessingStageContribution> = {};
  const slots = new Set<string>();
  const listeners: ((key: string, value: unknown) => void)[] = [];
  const api = {
    react: {},
    settings: {
      get: () => method,
      onChange: (fn: (key: string, value: unknown) => void) => {
        listeners.push(fn);
        return () => undefined;
      },
    },
    registerSettings: () => undefined,
    registerProcessingStage: (c: ProcessingStageContribution) => {
      stages = { ...stages, [c.id]: c };
    },
    unregisterProcessingStage: (id: string) => {
      const next = { ...stages };
      delete next[id];
      stages = next;
    },
    registerSlot: (c: { id: string }) => void slots.add(c.id),
    unregisterSlot: (id: string) => void slots.delete(id),
  } as unknown as SafelightAPI;
  return {
    api,
    order: () => Object.keys(stages),
    stage: () => stages[STAGE_ID],
    slots,
    // Another extension activated after this one.
    later: (id: string) => {
      stages = { ...stages, [id]: { id, name: id, phase: "scene-linear", glsl: "", uniforms: [] } };
    },
    choose: (value: string) => listeners.forEach((fn) => fn("method", value)),
  };
}

describe("the Denoise method Preference", () => {
  // Over the GPU's uniform limit, core blames the stage that tips its program
  // over, walking the stages in their registration order, so a stage that comes
  // last is the one refused. Turned on mid-session, the denoise must sit where
  // it sits when Safelight starts with it on.
  it("keeps the denoise's place among the stages when it is turned on mid-session", () => {
    const h = host("off");
    activate(h.api);
    h.later("zones.lab");
    h.choose("wavelet");
    assert.deepEqual(h.order(), [STAGE_ID, "zones.lab"]);
    assert.equal(h.stage()?.phase, "noise-reduction");
  });

  it("keeps its place through Off and back", () => {
    const h = host("nlm");
    activate(h.api);
    h.later("zones.lab");
    h.choose("off");
    h.choose("bilateral");
    assert.deepEqual(h.order(), [STAGE_ID, "zones.lab"]);
  });

  // The built-in denoiser stands down for any extension stage in the
  // noise-reduction phase, so Off must leave none there.
  it("hands noise reduction back to the built-in while Off, with nothing to render", () => {
    const h = host("off");
    activate(h.api);
    const stage = h.stage();
    assert.ok(stage);
    assert.notEqual(stage.phase, "noise-reduction");
    assert.equal(stage.glsl.trim(), "");
    assert.deepEqual(stage.uniforms, []);
    assert.equal(stage.passes, undefined);
    assert.equal(stage.dataKeys, undefined);
  });

  it("shows the built-in Detail sliders while Off and its own with a method", () => {
    const h = host("off");
    activate(h.api);
    assert.equal(h.slots.size, 0);
    h.choose("wavelet");
    assert.equal(h.slots.size, 1);
    h.choose("off");
    assert.equal(h.slots.size, 0);
  });
});

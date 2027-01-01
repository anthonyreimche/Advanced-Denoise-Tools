// The open photo's and the exports' side of source-read.ts, over a stand-in
// host: what is written to the open photo, and when, what a render of a photo
// that isn't open is told, and the update.
// Run: npm test

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STAGE_ID } from "../src/methods.ts";
import { initRuntime } from "../src/runtime.ts";
import type { ComputeUniformsInput, EditSnapshot, SafelightAPI } from "../src/safelight.d.ts";
import { FROM_SOURCE_KEY, UPDATE_LABEL } from "../src/source-read.ts";
import { markSince, storedRead, updateNoiseReduction, watchRead } from "../src/photo-read.ts";

const BOTH = { [`${STAGE_ID}.lumAmt`]: 50, "moire-reduction.reduce.amount": 30 };
const OLD = 1000;

interface Develop {
  photoId: string | null;
  paramBag: Record<string, unknown>;
  history: EditSnapshot[];
  historyIndex: number;
}

const step = (label: string, timestamp: number, paramBag: Record<string, unknown>) =>
  ({ label, timestamp, paramBag, params: { processVersion: 2 } }) as EditSnapshot;
const opened = (...history: EditSnapshot[]): Develop => ({
  photoId: "p",
  history,
  historyIndex: history.length - 1,
  paramBag: history[history.length - 1]?.paramBag ?? {},
});

function host(stored: Record<string, unknown> = {}) {
  const listeners = new Set<(s: Develop, prev: Develop) => void>();
  const writes: Record<string, unknown>[] = [];
  const patches: unknown[] = [];
  const settings = { ...stored };
  let state: Develop = { photoId: null, paramBag: {}, history: [], historyIndex: -1 };
  const set = (patch: Partial<Develop>) => {
    const prev = state;
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn(state, prev));
  };
  const develop = {
    getState: () => ({
      ...state,
      setDynParams: (values: Record<string, unknown>) => {
        writes.push(values);
        set({ paramBag: { ...state.paramBag, ...values } });
      },
      commitEdit: async (label: string) => void patches.push(label),
    }),
    subscribe: (fn: (s: Develop, prev: Develop) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const api = {
    settings: { get: (key: string, fallback: unknown) => settings[key] ?? fallback, set: (key: string, value: unknown) => void (settings[key] = value) },
    develop: { labels: { updateProcessing: "Update processing" } },
    params: { get: () => undefined },
    library: { isRawName: () => true },
    catalog: {
      getEditState: async () => ({ photoId: "p", stack: state.history, currentIndex: state.historyIndex }),
      applyBagPatch: async (id: string, patch: unknown, label: string) => {
        patches.push([id, patch, label]);
        return true;
      },
    },
    stores: { useDevelopStore: develop, useCatalogStore: { getState: () => ({ photos: [{ id: "p", filename: "p.nef" }] }) } },
  } as unknown as SafelightAPI;
  initRuntime(api);
  return { set, writes, patches, settings, bag: () => state.paramBag, listeners };
}

const SINCE = { readsPhotoSince: OLD * 2 };

describe("the open photo", () => {
  it("remembers when this computer first ran a version that reads the photo as it stands", () => {
    const h = host();
    const before = Date.now();
    markSince();
    const since = h.settings.readsPhotoSince as number;
    assert.ok(since >= before && since <= Date.now());
    markSince();
    assert.equal(h.settings.readsPhotoSince, since);
  });

  it("is told to keep its look as an older edit opens, before its first frame", () => {
    const h = host(SINCE);
    watchRead();
    h.set(opened(step("A", OLD, BOTH)));
    assert.deepEqual(h.writes, [{ [FROM_SOURCE_KEY]: 1 }]);
  });

  it("is marked as new when denoised since, so another computer reads it the same", () => {
    const h = host(SINCE);
    watchRead();
    h.set(opened(step("A", OLD * 3, BOTH)));
    assert.deepEqual(h.writes, [{ [FROM_SOURCE_KEY]: 0 }]);
  });

  it("has nothing written while it isn't denoised", () => {
    const h = host(SINCE);
    watchRead();
    h.set(opened(step("Original", OLD, {})));
    h.set(opened(step("A", OLD, { "moire-reduction.reduce.amount": 30 })));
    assert.deepEqual(h.writes, []);
  });

  it("follows an update and its undo", () => {
    const h = host(SINCE);
    watchRead();
    const before = step("A", OLD, BOTH);
    const after = step(UPDATE_LABEL, OLD * 3, { ...BOTH, [FROM_SOURCE_KEY]: 0 });
    h.set(opened(before));
    h.set(opened(before, after));
    assert.equal(h.bag()[FROM_SOURCE_KEY], 0);
    // Undo leaves a computed value the older step doesn't hold as it was.
    h.set({ historyIndex: 0 });
    assert.equal(h.bag()[FROM_SOURCE_KEY], 1);
  });

  it("is read at once when the extension starts with it open, and let go when it stops", () => {
    const h = host(SINCE);
    h.set(opened(step("A", OLD, BOTH)));
    const stop = watchRead();
    assert.equal(h.bag()[FROM_SOURCE_KEY], 1);
    stop();
    assert.equal(h.listeners.size, 0);
  });
});

describe("a photo that isn't open", () => {
  const input = (paramBag: Record<string, unknown>) => ({ photo: { id: "p", filename: "p.nef" }, paramBag }) as unknown as ComputeUniformsInput;

  it("is drawn by its own history", async () => {
    const h = host(SINCE);
    h.set(opened(step("A", OLD, BOTH)));
    assert.deepEqual(await storedRead(input(BOTH)), { fromSource: 1 });
    h.set(opened(step("A", OLD * 3, BOTH)));
    assert.deepEqual(await storedRead(input({ ...BOTH, [FROM_SOURCE_KEY]: 1 })), { fromSource: 0 });
  });

  it("isn't looked up while it isn't denoised", async () => {
    host(SINCE);
    assert.equal(await storedRead(input({})), null);
  });
});

describe("the update", () => {
  it("is one step that Undo takes back, after the edit in hand", async () => {
    const h = host(SINCE);
    watchRead();
    h.set(opened(step("A", OLD, BOTH)));
    await updateNoiseReduction();
    assert.deepEqual(h.patches, ["Edit", ["p", { [FROM_SOURCE_KEY]: 0 }, UPDATE_LABEL]]);
  });

  it("does nothing without a photo", async () => {
    const h = host(SINCE);
    await updateNoiseReduction();
    assert.deepEqual(h.patches, []);
  });
});

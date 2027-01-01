// Tells the stage which photos keep the older reading (source-read.ts): the
// photo open in Develop through its param bag, every other through the stage's
// computeUniforms. The panel's update is here too.

import type { CatalogPhoto, ComputeUniformsInput, DevelopState, UniformValue } from "./safelight";
import { FROM_SOURCE } from "./methods";
import { api } from "./runtime";
import { FROM_SOURCE_KEY, UPDATE_LABEL, denoises, drawsFromSource, type PhotoFacts } from "./source-read";

/** Setting: when this computer first ran a version that draws from the photo as
 *  the tools ahead leave it, in ms. */
const SINCE_KEY = "readsPhotoSince";

const factsOf = (filename: string | undefined): PhotoFacts => ({
  since: api().settings.get(SINCE_KEY, 0),
  updateProcessing: api().develop.labels.updateProcessing,
  raw: filename !== undefined && api().library.isRawName(filename),
  defaultOf: (key) => api().params.get(key)?.default,
});

function readOpenPhoto(): void {
  const { photoId, history, historyIndex, paramBag, setDynParams } = api().stores.useDevelopStore.getState();
  if (!photoId) return;
  const photo = api().stores.useCatalogStore.getState().photos.find((p: CatalogPhoto) => p.id === photoId);
  const fromSource = drawsFromSource(history, historyIndex, factsOf(photo?.filename)) ? 1 : 0;
  const held = paramBag[FROM_SOURCE_KEY];
  // A photo that holds no value reads as 0, so it is given one only once it is
  // denoised.
  if (held === fromSource || (held === undefined && !fromSource && !denoises(paramBag))) return;
  setDynParams({ [FROM_SOURCE_KEY]: fromSource });
}

/** Notes the first run of a version with the newer reading on this computer. */
export function markSince(): void {
  if (!api().settings.get(SINCE_KEY, 0)) api().settings.set(SINCE_KEY, Date.now());
}

/** Keeps the open photo's value right as photos open and their history moves,
 *  until the function it returns is called. Only while the stage that declares
 *  the value is registered: otherwise core takes it for an edit. */
export function watchRead(): () => void {
  const stop = api().stores.useDevelopStore.subscribe((s: DevelopState, prev: DevelopState) => {
    const moved = s.photoId !== prev.photoId || s.history !== prev.history || s.historyIndex !== prev.historyIndex;
    if (moved || s.paramBag[FROM_SOURCE_KEY] !== prev.paramBag[FROM_SOURCE_KEY]) readOpenPhoto();
  });
  readOpenPhoto();
  return stop;
}

/** The stage's computeUniforms. */
export async function storedRead({ photo, paramBag }: ComputeUniformsInput): Promise<Record<string, UniformValue> | null> {
  if (!denoises(paramBag)) return null;
  const edit = await api().catalog.getEditState(photo.id);
  return { [FROM_SOURCE]: drawsFromSource(edit?.stack ?? [], edit?.currentIndex ?? -1, factsOf(photo.filename)) ? 1 : 0 };
}

/** Gives the open photo the newer reading, as one history step, so Undo gives it
 *  its older look back. */
export async function updateNoiseReduction(): Promise<void> {
  const { photoId, commitEdit } = api().stores.useDevelopStore.getState();
  if (!photoId) return;
  await commitEdit("Edit");
  if (api().stores.useDevelopStore.getState().photoId !== photoId) return;
  await api().catalog.applyBagPatch(photoId, { [FROM_SOURCE_KEY]: 0 }, UPDATE_LABEL);
}

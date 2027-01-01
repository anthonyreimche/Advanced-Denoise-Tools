// Advanced Denoise — Safelight extension entry point.
//
// Preferences ▸ Extensions ▸ Advanced Denoise turns the extension's denoiser on
// and picks the method a photo starts with. Each photo then keeps its own method
// (stored in its edit, switchable in the Detail panel), so changing the
// Preference doesn't re-render photos already denoised. The controls render
// inside the core Detail panel via the "develop-detail" slot and feed values
// through the develop param bag. "Off" leaves a stage that renders nothing.
// Persistence / undo / presets / export / loupe all work through the host's
// generic processing-stage framework.

import type { SafelightAPI } from "./safelight";
import { initRuntime } from "./runtime";
import { STAGE_ID, idleStage, normalizeMethod, stageFor } from "./methods";
import { DenoiseControls } from "./controls";
import { markSince, storedRead, watchRead } from "./photo-read";

const METHOD_KEY = "method";
const SLOT_ID = `${STAGE_ID}.controls`;

let stopWatching: (() => void) | null = null;

function stopWatch(): void {
  stopWatching?.();
  stopWatching = null;
}

// "off" swaps the stage for idleStage rather than unregistering it, so the
// stage keeps its place in core's order, and removes the develop-detail slot:
// the core Detail panel falls back to its built-in NR sliders only when the
// slot is gone, not when it renders null.
function applyMethod(api: SafelightAPI, method: unknown): void {
  const stage = stageFor(method);
  api.registerProcessingStage(stage ? { ...stage, computeUniforms: storedRead } : idleStage());
  if (stage) {
    api.registerSlot({ id: SLOT_ID, slot: "develop-detail", component: DenoiseControls });
    stopWatching ??= watchRead();
  } else {
    api.unregisterSlot(SLOT_ID);
    stopWatch();
  }
}

export function activate(api: SafelightAPI): void {
  initRuntime(api);
  markSince();

  api.registerSettings({
    title: "Advanced Denoise",
    fields: [
      {
        key: METHOD_KEY,
        label: "Denoise method",
        hint: "The method a photo starts with when you first denoise it. Each photo keeps its own method, which you can change under Detail ▸ Noise Reduction. 'Off' uses the built-in noise reduction for every photo instead.",
        type: "select",
        default: "off",
        options: [
          { value: "off", label: "Off (built-in)" },
          { value: "wavelet", label: "Wavelet (à trous)" },
          { value: "bilateral", label: "Bilateral" },
          { value: "nlm", label: "Non-local means" },
        ],
      },
    ],
  });

  applyMethod(api, normalizeMethod(api.settings.get<unknown>(METHOD_KEY, "off")));
  api.settings.onChange((key, value) => {
    if (key === METHOD_KEY) applyMethod(api, normalizeMethod(value));
  });
}

export function deactivate(): void {
  // The host sweeps the registry (stage + slot + settings) on disable/uninstall
  // and recompiles the develop shader without this stage.
  stopWatch();
}

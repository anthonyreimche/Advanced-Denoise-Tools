# Advanced Denoise for Safelight

GPU noise reduction for Safelight's Develop module, with three methods to choose
from. It replaces the built-in noise reduction and runs at the same point:
scene-linear, before exposure.

## Turning it on

Open **Preferences ▸ Extensions ▸ Advanced Denoise** and pick a **Denoise
method**:

- **Off (built-in)**, the default, leaves Safelight's own noise reduction in
  place.
- **Wavelet (à trous)**, **Bilateral** or **Non-local means** turns this
  extension's denoiser on for every photo and sets the method a photo starts
  with.

Each photo keeps the method it was first denoised with. Changing the Preference
later doesn't change photos you've already denoised; to switch one, use the
method buttons at the top of **Detail ▸ Noise Reduction**. Only that photo's
method runs on it.

![Three sliders clear the coloured speckle and the grain from a tower at night, under buttons for three methods.](media/clip-methods.webp)

Choosing **Off** hands every photo back to the built-in noise reduction, so
photos denoised with this extension show without it until you pick a method
again. Their settings stay in their edits.

## With Lens Correction and other tools

From 1.4.0 the noise reduction works on the photo as the tools ahead of it leave
it: Lens Correction's vignetting and chromatic aberration, Flat Field & Dark
Frame, RAW Denoise, Wavelet Noise Reduction, Moiré Reduction, Capture Sharpening
and the like. Earlier versions worked on the photo as it was before them, so
raising **Luminance** or **Colour** took their work back out: with the vignetting
corrected, the corners went dark again.

Brightening a dark corner brightens its noise with it. The noise reduction
measures by how much, and takes as large a share of it out there as in the
centre.

A photo you denoised before 1.4.0 together with one of those tools keeps its look
until you click **Update noise reduction** under the sliders; Undo puts it back.
So do **Update processing** and **Reset all edits**. Every other photo looks as it
did.

## Methods

- **Wavelet (à trous)**: splits the photo into five scales (1, 2, 4, 8 and
  16 px) and, at each, removes the brightness detail that's no larger than that
  scale's noise. Each pixel is judged with its neighbours, so detail they share
  (faces, fur, water's ripples) comes through, while a lone noise peak goes
  with the noise around it instead of staying behind as a speck. A smooth
  gradient is left as it is. Colour is averaged with
  neighbours of the same brightness and colour, so it stops at edges. Tones are
  compared on a scale where noise is about as strong in the shadows as in the
  highlights, so **Detail** works the same in a dark scene as in a bright one.
- **Bilateral**: a fast edge-aware filter; good for heavier colour noise. It
  compares each neighbour with a lightly smoothed version of the pixel, so a
  lone noisy pixel is averaged away too. Like Wavelet, it compares tones on a
  scale where noise is about as strong in the shadows as in the highlights, so
  small dark features such as eyes stay dark.
- **Non-local means** (the **NLM** button): averages pixels whose surrounding
  patches look alike. Best on the finest grain, and the slowest. Like Wavelet,
  it compares patches on a scale where noise is about as strong in the shadows
  as in the highlights.

## Controls

The controls sit in **Develop ▸ Detail ▸ Noise Reduction**, under the method
buttons.

| Method | Control | Effect |
| --- | --- | --- |
| All | Luminance | How much luminance noise is removed |
| All | Colour | How much colour (chroma) noise is removed |
| Wavelet | Detail | How much fine detail is kept: lower removes more noise along with the faintest detail. A clean photo suits the default; a high-ISO one may need less |
| Wavelet | Scales | How many of the five scales are cleaned |
| Wavelet | Shadows | Removes more noise in the dark tones |
| Wavelet | Highlights | Removes more noise in the bright tones |
| Bilateral | Radius | How far the filter reaches: twice the Radius, in pixels. Higher smooths more |
| Bilateral | Detail | Edge preservation: higher keeps more fine detail. A setting of its own, apart from Wavelet's Detail |
| Non-local means | Strength | How unlike two patches may be and still be averaged: higher removes more noise. A clean photo needs little; a high-ISO one responds from the lower quarter up |
| Non-local means | Quality | Takes in a wider ring of candidate patches: higher removes a little more noise, and takes longer |

Shadows and Highlights act only on Wavelet: they raise how much noise counts
as noise on their tones, up to twice as much. Bilateral and Non-local means
ignore them, even when a photo or preset carries them from Wavelet.

Settings are stored per photo and take part in undo and redo. Develop presets
and Copy Settings carry the settings the photo they come from has moved, and
its method, so the method doesn't depend on what the Preference says. A
setting never moved from its default isn't stored, so it isn't carried: the
photo it's applied to keeps its own value for that setting, as with
Safelight's own sliders. Presets saved with version 1.2.0 or earlier carry
only Luminance, Colour, Shadows and Highlights.

Bilateral's Detail is its own setting from version 1.2.1. A Detail value a
photo was given before then stays with Wavelet, and Bilateral starts from its
default.

**Alt/Ctrl-drag preview**: as with the built-in Detail sliders, hold Alt or Ctrl
while dragging a knob to see the signal it affects on the canvas. **Colour**
shows the photo's colour on its own, with its brightness evened out and its
colour exaggerated, so colour noise stands out; every other knob shows the
luminance result. Release to return to the normal view.

## Languages

From 1.3.0, on Safelight 3.2.11 or newer, the Noise Reduction controls and
Preferences ▸ Advanced Denoise follow Safelight's language: English, French,
German, Simplified Chinese and Traditional Chinese. The translations are in
`locales/`, keyed by the English text. Undo's step names stay in English,
because they are saved with the edit.

## Requirements

Safelight 3.2.11 or later. Float render targets (`EXT_color_buffer_float`) are
used when available; without them the filter falls back to 8-bit.

The denoise adds two settings to Safelight's main develop program, and the
graphics card limits how many that program may hold. With many processing
extensions turned on, Safelight can leave a stage out to stay within the
limit, and a photo then renders and exports without it; the Export panel
names the stages it left out. Turning off extensions you don't use frees room.

Safelight leaves out the stage that takes the program over the limit, taking
the stages in the order they were added. The denoise takes its place when
Safelight starts, even while the Preference is Off, so picking a method
mid-session leaves the same stage out as starting with it would. Earlier
versions added the stage only when a method was picked, which put it last, so
it was the one left out until Safelight restarted.

## Build

```sh
npm install
npm test
npm run test:gpu   # on Safelight's renderer, in a checkout named by SAFELIGHT_CORE
npm run build      # → dist/index.js
```

Then install the folder through Safelight's Extensions store, or your dev
extensions folder.

## Licence

MIT

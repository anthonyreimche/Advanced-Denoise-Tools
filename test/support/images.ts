// Small synthetic photos for the CPU runs of the shaders: a seeded noise source
// with photon-like noise (its spread grows with brightness, plus a read-noise
// floor) and the measures the tests judge a denoised result by.

export type RGB = [number, number, number];
export const luma = ([r, g, b]: RGB): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export interface Image {
  size: number;
  px: RGB[];
}

export function read(img: Image, x: number, y: number): RGB {
  const cx = Math.min(img.size - 1, Math.max(0, Math.round(x)));
  const cy = Math.min(img.size - 1, Math.max(0, Math.round(y)));
  return img.px[cy * img.size + cx];
}

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A clean image from `tone(x, y)` and its noisy capture. `shot` is the photon
 *  noise variance per unit of linear value; `floor` the read-noise variance. */
export function capture(size: number, tone: (x: number, y: number) => number, shot: number, floor = 1e-5, seed = 7): { clean: Image; noisy: Image } {
  const next = random(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(next(), 1e-12))) * Math.cos(2 * Math.PI * next());
  const clean: RGB[] = [];
  const noisy: RGB[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = tone(x, y);
      clean.push([v, v, v]);
      noisy.push([v, v, v].map((c) => c + gauss() * Math.sqrt(shot * Math.max(c, 0) + floor)) as RGB);
    }
  }
  return { clean: { size, px: clean }, noisy: { size, px: noisy } };
}

/** The pixels at least `margin` from every border. */
function inner(size: number, margin: number): number[] {
  const out: number[] = [];
  for (let y = margin; y < size - margin; y++) for (let x = margin; x < size - margin; x++) out.push(y * size + x);
  return out;
}

/** Root-mean-square luma error against the clean image, on the square-root
 *  scale where noise is about as strong in the shadows as in the highlights. */
export function residual(img: Image, clean: Image, margin = 4): number {
  const at = inner(img.size, margin);
  const sum = at.reduce((s, i) => s + (Math.sqrt(Math.max(luma(img.px[i]), 0)) - Math.sqrt(luma(clean.px[i]))) ** 2, 0);
  return Math.sqrt(sum / at.length);
}

/** How a left-to-right gradient came through: the share of 4 px steps that
 *  came out flat (under a quarter of the true rise) and the share that jump
 *  (over three times it). A posterised gradient has both: plateaus joined by
 *  hard contours. */
export function gradientSteps(img: Image, clean: Image, margin = 8): { flat: number; jumps: number } {
  const root = (p: RGB) => Math.sqrt(Math.max(luma(p), 0));
  let flat = 0;
  let jumps = 0;
  let count = 0;
  for (let y = margin; y < img.size - margin; y++) {
    for (let x = margin; x < img.size - margin - 4; x++) {
      const rise = root(read(clean, x + 4, y)) - root(read(clean, x, y));
      const step = Math.abs(root(read(img, x + 4, y)) - root(read(img, x, y)));
      if (step < 0.25 * rise) flat++;
      if (step > 3 * rise) jumps++;
      count++;
    }
  }
  return { flat: flat / count, jumps: jumps / count };
}

const root = (p: RGB) => Math.sqrt(Math.max(luma(p), 0));

/** How much of the clean image's structure came through, on the square-root
 *  scale: the slope of the result against the clean image away from the
 *  borders. 1 keeps it all; 0 wipes it flat. */
export function structureKept(img: Image, clean: Image, margin = 8): number {
  const at = inner(img.size, margin);
  const mean = (im: Image) => at.reduce((s, i) => s + root(im.px[i]), 0) / at.length;
  const mo = mean(img);
  const mc = mean(clean);
  let num = 0;
  let den = 0;
  for (const i of at) {
    const c = root(clean.px[i]) - mc;
    num += (root(img.px[i]) - mo) * c;
    den += c * c;
  }
  return num / den;
}

/** Root-mean-square colour of a grey image's noise, on the square-root scale:
 *  red and blue against green. */
export function chromaNoise(img: Image, margin = 4): number {
  const at = inner(img.size, margin);
  const sum = at.reduce((s, i) => {
    const [r, g, b] = img.px[i].map((v) => Math.sqrt(Math.max(v, 0)));
    return s + (r - g) ** 2 + (b - g) ** 2;
  }, 0);
  return Math.sqrt(sum / at.length);
}

/** Pixels that stand out alone: each further from the mean of its eight
 *  neighbours, on the square-root scale, than three times their spread. Noise
 *  has a few; a denoise that smooths around its strongest peaks and keeps them
 *  leaves many, as salt-and-pepper dots. */
export function specks(img: Image, margin = 4): number {
  let count = 0;
  for (let y = margin; y < img.size - margin; y++) {
    for (let x = margin; x < img.size - margin; x++) {
      const around: number[] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) around.push(root(read(img, x + dx, y + dy)));
      const mean = around.reduce((s, v) => s + v, 0) / around.length;
      const spread = Math.sqrt(around.reduce((s, v) => s + (v - mean) ** 2, 0) / around.length);
      if (Math.abs(root(read(img, x, y)) - mean) > 3 * spread + 0.002) count++;
    }
  }
  return count;
}

/** The finest detail left, noise and texture alike: the mean square of a
 *  four-neighbour Laplacian on the square-root scale, ×1000. */
export function fineEnergy(img: Image, margin = 6): number {
  const at = inner(img.size, margin);
  const sum = at.reduce((s, i) => {
    const x = i % img.size;
    const y = (i - x) / img.size;
    const lap = 4 * root(read(img, x, y)) - root(read(img, x - 1, y)) - root(read(img, x + 1, y)) - root(read(img, x, y - 1)) - root(read(img, x, y + 1));
    return s + lap * lap;
  }, 0);
  return (1000 * sum) / at.length;
}

// Prepares an image for upload: shrinks it and re-encodes it through a canvas.
// Re-encoding matters, not just size: it drops everything that is not pixels (camera and location
// metadata, embedded scripts in odd formats), so what gets stored is a plain raster image.
//
// Written for phones, where most photos come from. What it has to survive (researched for iOS and
// Android in December 2026; see CLAUDE.md, "Photos from phones"):
// - The file's type cannot be trusted: an iPhone may hand over HEIC, Android an empty type. So the
//   type is never checked; the image is accepted if, and only if, the browser can decode it.
// - createImageBitmap's imageOrientation option makes the whole call fail on older browsers
//   (iOS 15, Chrome before 112), hence the three attempts in decode().
// - Safari cannot encode WebP and silently returns PNG instead, so support is tested once.
// - Phones have little memory and reload the page when it runs out: one image at a time, and
//   everything is released as soon as it is done with.
import { t } from './i18n.js';

const SIDES = [1600, 1280, 1024]; // longest side to try, in turn, until the result is small enough
const QUALITIES = [0.82, 0.7, 0.55];

/** The size that fits an image of width x height inside maxSide x maxSide, never enlarging it. */
export function fitWithin(width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

let webp; // whether this browser can encode WebP: tested on first use
async function outputType() {
  if (webp === undefined) {
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    const blob = await encode(probe, 'image/webp', 0.8);
    webp = Boolean(blob && blob.type === 'image/webp'); // a browser that cannot answers with PNG
  }
  return webp ? 'image/webp' : 'image/jpeg';
}

/**
 * Decodes an image the best way this browser allows. Returns { source, width, height, release },
 * with EXIF rotation already applied, or throws when the browser cannot read the image at all.
 */
async function decode(blob) {
  const fromBitmap = (bitmap) => ({ source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() });
  if (typeof createImageBitmap === 'function') {
    try {
      return fromBitmap(await createImageBitmap(blob, { imageOrientation: 'from-image' }));
    } catch {
      // an older browser that does not know the option, or a format it cannot decode this way
    }
    try {
      return fromBitmap(await createImageBitmap(blob)); // modern browsers apply the rotation by default
    } catch {
      // carry on to the <img> element, which decodes more formats (HEIC in Safari 17+)
    }
  }
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(t('img.unreadable'));
  }
  return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

/**
 * Returns a Blob (WebP, or JPEG in browsers that cannot encode WebP) no larger than maxBytes and no
 * bigger than 1600 px on its longest side; smaller if that is what it takes. Throws an Error with a
 * message for the user.
 */
export async function prepareImage(file, { maxBytes = 1_000_000 } = {}) {
  let bytes;
  try {
    // read it now: on Android a file from the photo picker can become unreadable a moment later
    bytes = new Blob([await file.arrayBuffer()], { type: file.type || '' });
  } catch {
    throw new Error(t('img.unreadable'));
  }
  const image = await decode(bytes);
  try {
    if (!image.width || !image.height) throw new Error(t('img.unreadable'));
    const type = await outputType();
    for (const side of SIDES) {
      const size = fitWithin(image.width, image.height, side);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(t('img.memory')); // what iOS does when canvas memory runs out
      try {
        if (type === 'image/jpeg') {
          context.fillStyle = '#fff'; // JPEG has no transparency: without this it would turn black
          context.fillRect(0, 0, size.width, size.height);
        }
        context.drawImage(image.source, 0, 0, size.width, size.height);
        for (const quality of QUALITIES) {
          const blob = await encode(canvas, type, quality);
          if (blob && blob.type === type && blob.size <= maxBytes) return blob;
        }
      } finally {
        canvas.width = canvas.height = 0; // gives the memory back at once on iOS
      }
    }
    throw new Error(t('img.tooBig'));
  } finally {
    image.release();
  }
}

// Prepares an image for upload: shrinks it and re-encodes it through a canvas.
// Re-encoding matters, not just size: it drops everything that is not pixels (camera and location
// metadata, embedded scripts in odd formats), so what gets stored is a plain raster image.

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
export const ACCEPT_ATTRIBUTE = ACCEPTED.join(',');

const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Returns a Blob (WebP, or JPEG in browsers that cannot encode WebP) no larger than maxBytes
 * and no bigger than maxSide pixels on its longest side. Throws an Error with a message for the user.
 */
export async function prepareImage(file, { maxSide = 1600, maxBytes = 1_000_000 } = {}) {
  if (!ACCEPTED.includes(file.type)) throw new Error('Formato no admitido: usa una imagen PNG, JPG o WebP.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('No se pudo leer la imagen.');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.82, 0.7, 0.55]) {
      const blob = await encode(canvas, type, quality);
      // a browser that cannot encode `type` silently returns PNG instead
      if (blob && blob.type === type && blob.size <= maxBytes) return blob;
    }
  }
  throw new Error('La imagen sigue siendo demasiado grande después de reducirla.');
}

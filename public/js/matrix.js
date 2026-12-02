// dist.bin: the travel time between every pair of stops, as tools/build_graph.py writes it.
// The times are symmetric (the network has no one-way roads), so only the half above the diagonal is
// stored, row by row: (0,1) (0,2) … (0,S-1) (1,2) … (S-2,S-1). Each value is an unsigned 16-bit
// little-endian integer in units of `unit` seconds (graph.json: dist.unit_seconds, a tenth of a second).
// That is a quarter of the size of a full float32 matrix; the rounding is at most half a unit.
// Pure: no DOM or worker dependencies, so the Node tests import it too.

/** The value of graph.json's dist.encoding that this file reads. */
export const ENCODING = 'u16-upper';

/** How many bytes dist.bin holds for S stops. */
export const packedBytes = (S) => S * (S - 1);

/**
 * Unpacks dist.bin into `out`, a row-major square matrix of seconds whose rows are `stride` long
 * (stride >= S; the cells beyond column and row S are left alone). Returns false when the buffer
 * is not the right size for S stops.
 */
export function unpackTimes(buffer, S, unit, out, stride) {
  if (buffer.byteLength !== packedBytes(S)) return false;
  const packed = new Uint16Array(buffer);
  let k = 0;
  for (let i = 0; i < S; i++) {
    out[i * stride + i] = 0;
    for (let j = i + 1; j < S; j++) {
      const seconds = packed[k++] * unit;
      out[i * stride + j] = seconds;
      out[j * stride + i] = seconds;
    }
  }
  return true;
}

// Seeded randomness, so a seed always grows the same two islands and a screenshot scene repeats.

/** mulberry32: a small, fast, seeded generator returning floats in [0, 1). */
export function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth value noise in [0, 1) over the unit square, from a coarse seeded lattice. */
export function createNoise(random, cells) {
  const lattice = new Float32Array(cells * cells);
  for (let i = 0; i < lattice.length; i += 1) lattice[i] = random();
  const at = (x, z) => lattice[(Math.min(cells - 1, Math.max(0, z)) * cells + Math.min(cells - 1, Math.max(0, x)))];
  return function noise(u, v) {
    const fx = Math.min(0.9999, Math.max(0, u)) * (cells - 1);
    const fz = Math.min(0.9999, Math.max(0, v)) * (cells - 1);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);
    const top = at(x0, z0) * (1 - sx) + at(x0 + 1, z0) * sx;
    const bottom = at(x0, z0 + 1) * (1 - sx) + at(x0 + 1, z0 + 1) * sx;
    return top * (1 - sz) + bottom * sz;
  };
}

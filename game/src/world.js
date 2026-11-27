// The world: one voxel grid holding two islands face to face — a floor island the player starts on
// and the same shape hanging from the ceiling, upside down. Generation is seeded, so a seed always
// grows the same islands, the same glimmer veins and the same anchor crystals.
import {
  AIR, ANCHOR, CEIL_SKIN, CENTER_X, CENTER_Z, CHALK, FLOOR_TOP, GLIMMER, ISLAND_RADIUS, LOAM,
  ROOT, SOOT, WORLD, BLOCK,
} from './config.js';
import { createNoise } from './random.js';

const SITES_PER_ISLAND = 5;

/**
 * Build the two islands for `random`. Returns a world whose cells can be read and written by index,
 * with the anchor crystals' cells and the two spawn points recorded.
 */
export function createWorld(random) {
  const { width: W, height: H, depth: D } = WORLD;
  const cells = new Uint8Array(W * H * D);

  const world = {
    width: W,
    height: H,
    depth: D,
    cells,
    version: 1,
    anchors: [],
    glimmerTotal: 0,
    spawn: { down: { x: CENTER_X + 0.5, y: FLOOR_TOP + 1.05, z: CENTER_Z + 6.5 }, up: null },
    index(x, y, z) {
      return (y * D + z) * W + x;
    },
    inside(x, y, z) {
      return x >= 0 && x < W && y >= 0 && y < H && z >= 0 && z < D;
    },
    get(x, y, z) {
      return world.inside(x, y, z) ? cells[world.index(x, y, z)] : AIR;
    },
    solid(x, y, z) {
      const id = world.get(x, y, z);
      return id !== AIR && BLOCK[id] !== undefined;
    },
    set(x, y, z, id) {
      if (!world.inside(x, y, z)) return;
      const at = world.index(x, y, z);
      if (cells[at] === id) return;
      cells[at] = id;
      world.version += 1;
    },
    touch() {
      world.version += 1;
    },
  };

  const shape = createNoise(random, 7);
  const ceilingShape = createNoise(random, 5);
  const depthNoise = createNoise(random, 9);

  // Two mirrored columns per (x, z): the floor island's crust at FLOOR_TOP and its underside below,
  // the ceiling island's crust at CEIL_SKIN and its underside above.
  for (let z = 0; z < D; z += 1) {
    for (let x = 0; x < W; x += 1) {
      const u = (x + 0.5 - CENTER_X) / ISLAND_RADIUS;
      const v = (z + 0.5 - CENTER_Z) / ISLAND_RADIUS;
      const shade = 0.86 + depthNoise((x + 0.5) / W, (z + 0.5) / D) * 0.3;

      const floorEdge = Math.hypot(u, v) * (0.82 + shape((x + 0.5) / W, (z + 0.5) / D) * 0.42);
      if (floorEdge < 1) {
        const thick = 3 + Math.round((1 - floorEdge * floorEdge) * 4 + depthNoise((z + 0.5) / D, (x + 0.5) / W) * 2);
        buildColumn(world, x, z, FLOOR_TOP, thick, -1, shade);
      }

      const ceilEdge = Math.hypot(u + 0.03, v - 0.02) * (0.84 + ceilingShape((x + 0.5) / D, (z + 0.5) / W) * 0.4);
      if (ceilEdge < 1) {
        const thick = 3 + Math.round((1 - ceilEdge * ceilEdge) * 4 + depthNoise((x + 0.5) / W, (z + 0.5) / D) * 2);
        buildColumn(world, x, z, CEIL_SKIN, thick, 1, shade);
      }
    }
  }

  // A pair of chalk spires on the floor island and a pair of hanging spurs on the ceiling give both
  // landscapes a silhouette worth walking toward.
  for (const [sx, sz, tall] of [[9, 15, 4], [16, 33, 3]]) {
    for (let i = 0; i < tall; i += 1) world.set(sx, FLOOR_TOP + 1 + i, sz, i === tall - 1 ? CHALK : SOOT);
  }
  for (const [sx, sz, long] of [[33, 10, 4], [31, 36, 3]]) {
    for (let i = 0; i < long; i += 1) world.set(sx, CEIL_SKIN - 1 - i, sz, i === long - 1 ? CHALK : SOOT);
  }

  scatterGlimmers(world, random, FLOOR_TOP);
  scatterGlimmers(world, random, CEIL_SKIN);

  // The anchor crystals: one standing on the floor island, one hanging under the inverted island,
  // both on the world's centre line so a flip drops the player onto the other.
  world.anchors = [
    { cell: { x: CENTER_X, y: FLOOR_TOP + 1, z: CENTER_Z }, from: 'down' },
    { cell: { x: CENTER_X, y: CEIL_SKIN - 1, z: CENTER_Z }, from: 'up' },
  ];
  for (const anchor of world.anchors) world.set(anchor.cell.x, anchor.cell.y, anchor.cell.z, ANCHOR);

  world.spawn.up = { x: CENTER_X + 0.5, y: CEIL_SKIN - 0.05, z: CENTER_Z + 6.5 };
  return world;
}

/**
 * Fill one island column from its crust cell `skin` inward: two loam cells, chalk under them, soot at
 * the core and an unbreakable Rootbind cap on the far side. `dir` is -1 for the floor island (deeper
 * is down) and 1 for the inverted one (deeper is up).
 */
function buildColumn(world, x, z, skin, thick, dir, shade) {
  for (let i = 0; i < thick; i += 1) {
    const y = skin + dir * i;
    let id = CHALK;
    if (i === 0 || i === 1) id = LOAM;
    else if (i >= thick - 1) id = ROOT;
    else if (i >= thick - 3) id = SOOT;
    world.set(x, y, z, id);
  }
  // Dark patches of soot break up the crust, so an island reads as rock rather than a flat sheet.
  if (shade < 0.9) world.set(x, skin, z, SOOT);
}

/** Sow a handful of glowing veins across one island's crust, at the crust level so they are visible. */
function scatterGlimmers(world, random, skin) {
  let placed = 0;
  for (let attempt = 0; attempt < 240 && placed < SITES_PER_ISLAND; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const distance = ISLAND_RADIUS * (0.3 + random() * 0.55);
    const x = Math.round(CENTER_X + Math.cos(angle) * distance);
    const z = Math.round(CENTER_Z + Math.sin(angle) * distance);
    if (Math.abs(x - CENTER_X) < 3 && Math.abs(z - CENTER_Z) < 9) continue;
    if (world.get(x, skin, z) === AIR) continue;

    const cells = [[x, z]];
    const extra = random() < 0.55 ? 1 : 0;
    for (let i = 0; i < extra; i += 1) {
      const side = random() < 0.5 ? [-1, 0] : [0, -1];
      cells.push([x + side[0], z + side[1]]);
    }
    for (const [cx, cz] of cells) {
      if (world.get(cx, skin, cz) === AIR) continue;
      world.set(cx, skin, cz, GLIMMER);
      world.glimmerTotal += 1;
    }
    placed += 1;
  }
}

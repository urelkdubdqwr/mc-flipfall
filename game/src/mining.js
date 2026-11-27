// Mining and building: the walk down the view ray to the first block, the hold that breaks it, and
// the click that spends a block from your pail into an empty cell. Glimmers are collected, not kept.
import { AIR, BLOCK, BODY, GLIMMER, GLIMMER_SCORE, HOTBAR } from './config.js';

const STEP_ALONG_RAY = 0.02;

/** The first solid cell along the ray, with the empty cell in front of the face that was hit. */
export function raycastVoxel(world, origin, direction, reach) {
  let before = null;
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const dx = direction.x / length;
  const dy = direction.y / length;
  const dz = direction.z / length;
  for (let t = 0; t <= reach; t += STEP_ALONG_RAY) {
    const x = Math.floor(origin.x + dx * t);
    const y = Math.floor(origin.y + dy * t);
    const z = Math.floor(origin.z + dz * t);
    if (!world.inside(x, y, z)) break;
    const id = world.get(x, y, z);
    if (id !== AIR) return { cell: { x, y, z }, before, block: id };
    before = { x, y, z };
  }
  return null;
}

function sameCell(a, b) {
  return a && b && a.x === b.x && a.y === b.y && a.z === b.z;
}

/**
 * Hold to break: progress builds while the same block stays under the crosshair and falls back to
 * nothing when it changes. The anchor crystal and Rootbind ignore the pick.
 */
export function updateMining(game, dt) {
  const target = game.target;
  const kind = target && BLOCK[target.block];
  if (!target || !kind || kind.mine === Infinity || !Number.isFinite(kind.mine)) {
    game.mining = null;
    return;
  }
  if (!game.mining || !sameCell(game.mining.cell, target.cell)) {
    game.mining = { cell: { ...target.cell }, progress: 0 };
  }
  game.mining.progress += dt / kind.mine;
  if (game.mining.progress >= 1) {
    breakBlock(game, target.cell);
    game.mining = null;
  }
}

/** Take one block out of the world and pay for it: inventory, or a glimmer for the goal. */
export function breakBlock(game, cell) {
  const id = game.world.get(cell.x, cell.y, cell.z);
  const kind = BLOCK[id];
  if (!kind || kind.mine === Infinity) return;
  game.world.set(cell.x, cell.y, cell.z, AIR);
  game.onBlockBroken?.(cell, id);

  if (id === GLIMMER) {
    game.run.glimmers += 1;
    game.run.score += GLIMMER_SCORE;
    game.run.grip = Math.min(game.run.gripMax, game.run.grip + 1);
    game.run.message = `Glimmer ${game.run.glimmers} of ${game.run.total} · +${GLIMMER_SCORE}`;
    game.run.messageTime = 1.8;
    game.onGlimmer?.(cell);
  } else if (kind.placeable) {
    game.run.stock[id] = (game.run.stock[id] ?? 0) + 1;
  }
}

function overlapsPlayer(player, cell) {
  const head = player.pos.y + player.upSign * BODY.height;
  const yMin = Math.min(player.pos.y, head);
  const yMax = Math.max(player.pos.y, head);
  return cell.x + 1 > player.pos.x - BODY.half && cell.x < player.pos.x + BODY.half
    && cell.z + 1 > player.pos.z - BODY.half && cell.z < player.pos.z + BODY.half
    && cell.y + 1 > yMin && cell.y < yMax;
}

/** Put the held block kind into `cell` if it is empty, touching the world and not inside the player. */
export function placeBlock(game, cell, kind) {
  if (!cell || !kind) return false;
  if (!game.world.inside(cell.x, cell.y, cell.z)) return false;
  if (game.world.get(cell.x, cell.y, cell.z) !== AIR) return false;
  if ((game.run.stock[kind] ?? 0) <= 0) return false;
  if (overlapsPlayer(game.player, cell)) return false;
  const touching = game.world.solid(cell.x + 1, cell.y, cell.z) || game.world.solid(cell.x - 1, cell.y, cell.z)
    || game.world.solid(cell.x, cell.y + 1, cell.z) || game.world.solid(cell.x, cell.y - 1, cell.z)
    || game.world.solid(cell.x, cell.y, cell.z + 1) || game.world.solid(cell.x, cell.y, cell.z - 1);
  if (!touching) return false;
  game.world.set(cell.x, cell.y, cell.z, kind);
  game.run.stock[kind] -= 1;
  game.onBlockPlaced?.(cell, kind);
  return true;
}

/** The kind the hotbar slot currently holds. */
export function heldKind(game) {
  return HOTBAR[game.run.slot] ?? HOTBAR[0];
}

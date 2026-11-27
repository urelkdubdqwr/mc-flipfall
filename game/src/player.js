// The walker: an axis-aligned body with a direction of "up". Everything is written once in terms of
// `upSign` (+1 with feet on a floor, -1 while walking under the inverted island), so the flip needs no
// second set of rules: gravity pulls toward the feet, jumps push away from them, the camera rolls 180°.
import { BODY, EYE, GRAVITY, JUMP_SPEED, MAX_FALL, WALK_SPEED } from './config.js';

const EPS = 1e-4;
const SLIDE = 0.08;

export function createPlayer(at, upSign = 1) {
  return {
    pos: { x: at.x, y: at.y, z: at.z },
    vel: { x: 0, y: 0, z: 0 },
    upSign,
    onGround: false,
    yaw: 0,
    pitch: 0,
  };
}

/** True when the player's box at `pos` overlaps a solid cell. */
function boxHits(world, pos, upSign) {
  const head = pos.y + upSign * BODY.height;
  const yMin = Math.min(pos.y, head) + EPS;
  const yMax = Math.max(pos.y, head) - EPS;
  const xMin = Math.floor(pos.x - BODY.half + EPS);
  const xMax = Math.floor(pos.x + BODY.half - EPS);
  const zMin = Math.floor(pos.z - BODY.half + EPS);
  const zMax = Math.floor(pos.z + BODY.half - EPS);
  for (let y = Math.floor(yMin); y <= Math.floor(yMax); y += 1) {
    for (let z = zMin; z <= zMax; z += 1) {
      for (let x = xMin; x <= xMax; x += 1) {
        if (world.solid(x, y, z)) return true;
      }
    }
  }
  return false;
}

/** True when a box centred like the player at `pos` would overlap a solid cell (used when placing). */
export function bodyAt(world, pos, upSign) {
  return boxHits(world, pos, upSign);
}

/** Nudge one axis by `delta`, a small step at a time; stop at the first cell it would enter. */
function slide(world, player, axis, delta) {
  if (delta === 0) return false;
  const steps = Math.max(1, Math.ceil(Math.abs(delta) / SLIDE));
  const step = delta / steps;
  for (let i = 0; i < steps; i += 1) {
    const before = player.pos[axis];
    player.pos[axis] = before + step;
    if (boxHits(world, player.pos, player.upSign)) {
      player.pos[axis] = before;
      return true;
    }
  }
  return false;
}

export function stepPlayer(player, world, move, dt) {
  const forwardX = -Math.sin(player.yaw);
  const forwardZ = -Math.cos(player.yaw);
  // Screen-right follows the camera's rolled up vector: a 180° roll swaps left and right, so strafe
  // is negated while inverted instead of walking against the view.
  const rightX = player.upSign * Math.cos(player.yaw);
  const rightZ = -player.upSign * Math.sin(player.yaw);

  const wishX = forwardX * move.forward + rightX * move.strafe;
  const wishZ = forwardZ * move.forward + rightZ * move.strafe;
  const length = Math.hypot(wishX, wishZ);
  const targetX = length > 0 ? (wishX / length) * WALK_SPEED : 0;
  const targetZ = length > 0 ? (wishZ / length) * WALK_SPEED : 0;
  const grip = player.onGround ? 1 - Math.exp(-dt * 18) : 1 - Math.exp(-dt * 5);
  player.vel.x += (targetX - player.vel.x) * grip;
  player.vel.z += (targetZ - player.vel.z) * grip;

  player.vel.y -= player.upSign * GRAVITY * dt;
  player.vel.y = Math.max(-MAX_FALL, Math.min(MAX_FALL, player.vel.y));
  if (move.jump && player.onGround) {
    // Away from the feet: up when standing on the floor, down when walking under the inverted island.
    player.vel.y = player.upSign * JUMP_SPEED;
    player.onGround = false;
  }

  slide(world, player, 'x', player.vel.x * dt);
  slide(world, player, 'z', player.vel.z * dt);
  const landed = slide(world, player, 'y', player.vel.y * dt);
  if (landed) player.vel.y = 0;

  // Standing still leaves no collision to notice, so probe a hair toward the feet.
  if (!landed) {
    const probe = { x: player.pos.x, y: player.pos.y - player.upSign * 0.04, z: player.pos.z };
    player.onGround = player.vel.y * player.upSign <= 0.001 && boxHits(world, probe, player.upSign);
  } else {
    player.onGround = player.vel.y === 0;
  }
}

/** Eye position: EYE above the feet along the player's own up. */
export function eyeOf(player) {
  return { x: player.pos.x, y: player.pos.y + player.upSign * EYE, z: player.pos.z };
}

/** Unit look vector: horizontal from yaw, vertical from pitch, both measured in the player's frame. */
export function lookOf(player) {
  const cos = Math.cos(player.pitch);
  return {
    x: -Math.sin(player.yaw) * cos,
    y: player.upSign * Math.sin(player.pitch),
    z: -Math.cos(player.yaw) * cos,
  };
}

/** Camera up vector: world up normally, world down while inverted, so the horizon stays level-ish. */
export function upOf(player) {
  return { x: 0, y: player.upSign, z: 0 };
}

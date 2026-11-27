// The run itself: state, the per-step simulation, the score, the way you lose and the way you win.
// Everything here is plain data plus stepGame, so a screenshot scene can drive the same rules.
import {
  FALL_PENALTY, GRIP_MAX, REACH, STORAGE_KEY, VOID_HIGH, VOID_LOW,
} from './config.js';
import { heldKind, placeBlock, raycastVoxel, updateMining } from './mining.js';
import { createPlayer, eyeOf, lookOf, stepPlayer } from './player.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';

export const MODE = { TITLE: 'title', PLAY: 'play', PAUSED: 'paused', WON: 'won', LOST: 'lost' };

export function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(STORAGE_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function freshRun(world) {
  return {
    mode: MODE.TITLE,
    glimmers: 0,
    total: world.glimmerTotal,
    score: 0,
    grip: GRIP_MAX,
    gripMax: GRIP_MAX,
    falls: 0,
    time: 0,
    slot: 0,
    stock: { 1: 0, 2: 0, 3: 0 },
    message: '',
    messageTime: 0,
    best: readBest(),
  };
}

export function createGame(seed) {
  const world = createWorld(createRandom(seed));
  return {
    seed,
    world,
    player: createPlayer(world.spawn.down, 1),
    run: freshRun(world),
    target: null,
    mining: null,
    frameTime: 0,
    shake: 0,
    flip: { cooldown: 0 },
  };
}

/** Grow both islands again from the same seed — a fresh run, not a patched-over one. */
export function resetRun(game) {
  const world = createWorld(createRandom(game.seed));
  game.world = world;
  game.player = createPlayer(world.spawn.down, 1);
  game.player.yaw = 0;
  game.target = null;
  game.mining = null;
  game.shake = 0;
  game.flip.cooldown = 0;
  game.run = freshRun(world);
  game.run.mode = MODE.PLAY;
}

function respawnPoint(game) {
  return game.player.upSign === -1 ? game.world.spawn.up : game.world.spawn.down;
}

/** Off the edge is the fail: the void takes a grip and score, and puts you back on your anchor. */
export function fallOut(game) {
  const { run } = game;
  run.grip -= 1;
  run.falls += 1;
  run.score = Math.max(0, run.score - FALL_PENALTY);
  const at = respawnPoint(game);
  game.player.pos = { x: at.x, y: at.y, z: at.z };
  game.player.vel = { x: 0, y: 0, z: 0 };
  game.shake = 0.5;
  game.onFall?.();
  if (run.grip <= 0) {
    run.mode = MODE.LOST;
    run.message = '';
    game.onLost?.();
    return;
  }
  game.message = `The void takes ${FALL_PENALTY} · ${run.grip} grip left`;
  run.messageTime = 3;
}

function win(game) {
  const { run } = game;
  run.score += Math.max(0, 400 - Math.floor(run.time) * 2);
  run.mode = MODE.WON;
  const seconds = Math.floor(run.time);
  if (run.best === 0 || seconds < run.best) {
    run.best = seconds;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(seconds));
    } catch {
      // Storage can be off: the best time then lasts this visit only.
    }
  }
  game.onWon?.();
}

/**
 * One fixed step. `controls` carries movement, jump, a held dig and the number of place clicks; the
 * look angles live on the player (main applies the mouse, shots.js sets them directly).
 */
export function stepGame(game, controls, dt) {
  const { run, player, world } = game;
  game.flip.cooldown = Math.max(0, game.flip.cooldown - dt);
  game.shake = Math.max(0, game.shake - dt * 2);
  if (run.messageTime > 0) {
    run.messageTime -= dt;
    if (run.messageTime <= 0) run.message = '';
  }
  if (run.mode !== MODE.PLAY) return;

  run.time += dt;
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch));
  stepPlayer(player, world, controls, dt);

  game.target = raycastVoxel(world, eyeOf(player), lookOf(player), REACH);

  if (controls.digging) updateMining(game, dt);
  else game.mining = null;

  for (let i = 0; i < (controls.places ?? 0); i += 1) {
    const kind = heldKind(game);
    const spot = game.target?.before ?? null;
    if (placeBlock(game, spot, kind)) {
      game.onBlockPlaced?.(spot, kind);
      game.target = raycastVoxel(world, eyeOf(player), lookOf(player), REACH);
    }
  }

  if (player.pos.y < VOID_LOW || player.pos.y > VOID_HIGH) fallOut(game);
  else if (run.glimmers >= run.total) win(game);
}

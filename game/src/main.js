// Boot and the one loop: the mouse turns the view, input becomes a fixed-step simulation, the HUD reads
// the run and the renderer paints it. Title, play, paused, won and lost are all just run modes here.
import { BLOCK, GLIMMER, GLIMMER_SCORE, STEP } from './config.js';
import { MODE, createGame, flipGravity, resetRun, stepGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { breakBlock } from './mining.js';
import { createRenderer } from './render.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const canvas = document.getElementById('game');
const pauseScreen = document.getElementById('pause');
const shot = params.get('shot');
const renderer = createRenderer(canvas, { still: shot !== null });
const hud = createHud();
const game = createGame(seed);

// Broken blocks throw their own coloured shards; the renderer owns the particles.
game.onBlockBroken = (cell, id) => {
  const kind = BLOCK[id];
  if (kind) renderer.burst(cell, kind.color);
};

const input = createInput(canvas, (locked) => {
  if (locked) {
    pauseScreen.classList.add('hidden');
    if (game.run.mode === MODE.PAUSED) game.run.mode = MODE.PLAY;
  } else if (game.run.mode === MODE.PLAY) {
    game.run.mode = MODE.PAUSED;
    pauseScreen.classList.remove('hidden');
  }
});

function begin() {
  resetRun(game);
  hud.showTitle(false);
  hud.showEnd(MODE.PLAY);
  pauseScreen.classList.add('hidden');
  input.lock();
}

document.getElementById('start').addEventListener('click', begin);
document.getElementById('again').addEventListener('click', begin);
pauseScreen.addEventListener('click', () => input.lock());

let last = performance.now();
let accumulator = 0;
let pendingPlaces = 0;
let shownEnd = null;
let ready = false;
const controls = { forward: 0, strafe: 0, jump: false, digging: false, places: 0 };
const IDLE = { forward: 0, strafe: 0, jump: false, digging: false, places: 0 };

// Shot scenes are staged once and then held still: the renderer keeps animating, the simulation does
// not, so a capture taken at any moment shows exactly the scene shots.json asked for.
const SHOT_SCENES = new Set(['start', 'play', 'end']);
const stillShot = SHOT_SCENES.has(shot);

/** Break the first glimmer the world holds, so the play still shows goal progress and its score. */
function collectFirstGlimmer() {
  const { world, run } = game;
  for (let y = 0; y < world.height; y += 1) {
    for (let z = 0; z < world.depth; z += 1) {
      for (let x = 0; x < world.width; x += 1) {
        if (world.get(x, y, z) !== GLIMMER) continue;
        breakBlock(game, { x, y, z });
        if (run.glimmers > 0) return;
      }
    }
  }
}

/** Deterministic scenes behind the `?shot=` queries in shots.json, for the hand-in screenshots. */
function setupShot() {
  if (!stillShot) return;
  hud.showTitle(shot === 'start');
  if (shot === 'start') {
    // Title scene: sit in the gap between the islands and look across it, so the shelf frames the
    // title from below and the inverted island hangs above it.
    game.player.pos = { x: 24.5, y: 32, z: 46 };
    game.player.yaw = 0;
    game.player.pitch = 0;
    return;
  }
  resetRun(game);
  if (shot === 'play') {
    // Mid-flip: carry one glimmer, strike the floor anchor, then hold the player in the air under the
    // inverted island, falling up at it, with the flip cooldown and its message still live.
    collectFirstGlimmer();
    game.player.pos = { x: 24.5, y: 21.05, z: 30.5 };
    game.player.yaw = 0;
    flipGravity(game);
    for (let i = 0; i < 42; i += 1) stepGame(game, IDLE, STEP);
    // Hold the still just under the ceiling crust, tilted into the throat: the hanging island fills
    // the bottom of the frame with the opposite island's underside above it, and the ceiling anchor,
    // its shaft and the glimmer veins at (29..34, 44, 15..20) all sit in the shot.
    game.player.pos = { x: 27, y: 39.4, z: 37.5 };
    game.player.yaw = -0.3;
    game.player.pitch = 0.03;
    game.target = null;
    game.run.time = 78;
  }
  if (shot === 'end') {
    // The card reads best over the throat, not a flat patch of crust: stand back on the shelf and
    // look across the gap, so both islands and the anchor's shaft frame the tally.
    game.player.pos = { x: 28.5, y: 21.05, z: 40 };
    game.player.yaw = 0.35;
    game.player.pitch = 0.12;
    const { run } = game;
    run.glimmers = run.total;
    run.time = 96;
    run.best = 96;
    run.score = run.total * GLIMMER_SCORE + Math.max(0, 400 - Math.floor(run.time) * 2);
    run.mode = MODE.WON;
    hud.fillEnd(game);
    hud.showEnd(MODE.WON);
  }
}

setupShot();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(MAX_FRAME, (now - last) / 1000);
  last = now;
  game.frameTime = dt;

  const look = input.takeLook();
  if (game.run.mode === MODE.PLAY) {
    game.player.yaw -= look.yaw;
    game.player.pitch -= look.pitch;
  }

  const slot = input.takeSlot();
  if (slot >= 0) game.run.slot = slot;
  pendingPlaces += input.takePlaces();
  if (input.takeConfirm() && game.run.mode !== MODE.PLAY) begin();

  const move = input.move();
  controls.forward = game.run.mode === MODE.PLAY ? move.forward : 0;
  controls.strafe = game.run.mode === MODE.PLAY ? move.strafe : 0;
  controls.jump = game.run.mode === MODE.PLAY ? move.jump : false;
  controls.digging = game.run.mode === MODE.PLAY ? input.digging : false;

  if (!stillShot) {
    accumulator = Math.min(accumulator + dt, 0.5);
    while (accumulator >= STEP) {
      controls.places = pendingPlaces;
      pendingPlaces = 0;
      stepGame(game, controls, STEP);
      accumulator -= STEP;
    }
  }

  hud.update(game);
  if (game.run.mode === MODE.WON || game.run.mode === MODE.LOST) {
    if (shownEnd !== game.run.mode) {
      hud.fillEnd(game);
      hud.showEnd(game.run.mode);
      shownEnd = game.run.mode;
    }
  } else {
    shownEnd = null;
  }

  renderer.draw(game);
  if (!ready) {
    ready = true;
    window.__flipfall.ready = true;
  }
}

window.__flipfall = {
  game, renderer, hud, input, ready: false, shot, staged: stillShot,
  flip: () => flipGravity(game),
};
requestAnimationFrame(frame);

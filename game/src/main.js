// Boot and the one loop: the mouse turns the view, input becomes a fixed-step simulation, the HUD reads
// the run and the renderer paints it. Title, play, paused, won and lost are all just run modes here.
import { STEP } from './config.js';
import { MODE, createGame, resetRun, stepGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const pauseScreen = document.getElementById('pause');
const renderer = createRenderer(canvas);
const hud = createHud();
const game = createGame(seed);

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
const controls = { forward: 0, strafe: 0, jump: false, digging: false, places: 0 };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(MAX_FRAME, (now - last) / 1000);
  last = now;
  game.frameTime = dt;

  const look = input.takeLook();
  if (game.run.mode === MODE.PLAY) {
    game.player.yaw += look.yaw;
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

  accumulator = Math.min(accumulator + dt, 0.5);
  while (accumulator >= STEP) {
    controls.places = pendingPlaces;
    pendingPlaces = 0;
    stepGame(game, controls, STEP);
    accumulator -= STEP;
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
}

window.__flipfall = { game, renderer, hud, input };
requestAnimationFrame(frame);

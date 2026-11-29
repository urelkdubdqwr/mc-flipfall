// Boot and the one loop: the mouse turns the view, input becomes a fixed-step simulation, the HUD reads
// the run and the renderer paints it. Title, play, paused, won and lost are all just run modes here.
import {
  AIR, BLOCK, CEIL_SKIN, CENTER_X, CENTER_Z, CHALK, FLOOR_TOP, GLIMMER, GLIMMER_SCORE, LOAM, REACH,
  SOOT, STEP,
} from './config.js';
import { MODE, createGame, flipGravity, resetRun, stepGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { breakBlock, raycastVoxel } from './mining.js';
import { eyeOf, lookOf } from './player.js';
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

// Shot scenes are staged once and then held still: the renderer keeps animating, the simulation does
// not, so a capture taken at any moment shows exactly the scene shots.json asked for.
const SHOT_SCENES = new Set(['start', 'play', 'build', 'end']);
const stillShot = SHOT_SCENES.has(shot);

/** Break the first `count` glimmers the world holds, so a still shows real goal progress and score. */
function collectGlimmers(count) {
  const { world, run } = game;
  for (let y = 0; y < world.height && run.glimmers < count; y += 1) {
    for (let z = 0; z < world.depth && run.glimmers < count; z += 1) {
      for (let x = 0; x < world.width && run.glimmers < count; x += 1) {
        if (world.get(x, y, z) !== GLIMMER) continue;
        breakBlock(game, { x, y, z });
      }
    }
  }
}

/** Deterministic scenes behind the `?shot=` queries in shots.json, for the hand-in screenshots. */
function setupShot() {
  if (!stillShot) return;
  hud.showTitle(shot === 'start');
  if (shot === 'start') {
    // Title scene: stand on the shelf's near rim, looking across the throat. The crust frames the
    // bottom of the card, the inverted island hangs across the top, and the throat's dust and
    // glimmer veins keep the world moving behind the copy.
    game.player.pos = { x: 25.5, y: 21.05, z: 39 };
    game.player.yaw = 0.34;
    game.player.pitch = 0.12;
    game.player.vel = { x: 0, y: 0, z: 0 };
    game.player.onGround = true;
    game.target = null;
    // Two glimmers on the shelf in front of the lens: warm lights through the title copy, so the
    // still is not just a dark field with one aqua crystal.
    for (const [x, z] of [[20, 30], [28, 26]]) {
      if (game.world.get(x, FLOOR_TOP, z) !== AIR) game.world.set(x, FLOOR_TOP, z, GLIMMER);
    }
    return;
  }
  resetRun(game);
  if (shot === 'play') {
    // The flip itself, held mid-fall: the player is off the shelf and climbing, and the camera is
    // part-way through the roll, so the view tilts while both islands stay in frame — the shelf you
    // left low in the picture, the inverted island above it. The two anchor shafts run together as
    // one beam through the throat, with the drifting blocks between them.
    game.player.upSign = -1;
    game.player.pos = { x: 24.5, y: 32.6, z: 70 };
    game.player.yaw = 0;
    game.player.pitch = -0.0434;
    game.cameraRoll = 0.62;
    // Thin the throat's specks so the islands, the beam and the falling walker carry the cover.
    game.stillQuiet = true;
    // The walker, caught mid-air between the islands, with a short trail dragging under them. The
    // tilt counters most of the camera's roll, so the body stands in the frame and only leans a
    // little into the fall.
    game.stillTrail = { x: 27.2, y: 30.3, z: 62, yaw: 0.2, tilt: -0.41 };
    game.player.vel = { x: 0, y: 3.2, z: 0 };
    game.player.onGround = false;
    collectGlimmers(4);
    // Wipe the scattered veins and sow a few by hand: three on each crust, all off the centre line, so
    // both islands read with ore on them and the single throat beam stays clear.
    for (const skin of [FLOOR_TOP, CEIL_SKIN]) {
      for (let z = 0; z < game.world.depth; z += 1) {
        for (let x = 0; x < game.world.width; x += 1) {
          if (game.world.get(x, skin, z) === GLIMMER) game.world.set(x, skin, z, LOAM);
        }
      }
      let sown = 0;
      for (const [x, z] of [[20, 32], [28, 32], [22, 36], [26, 36], [19, 30], [29, 30]]) {
        if (sown >= 3) break;
        if (game.world.get(x, skin, z) === AIR) continue;
        if (Math.hypot(x + 0.5 - CENTER_X, z + 0.5 - CENTER_Z) < 5) continue;
        game.world.set(x, skin, z, GLIMMER);
        sown += 1;
      }
    }
    game.target = raycastVoxel(game.world, eyeOf(game.player), lookOf(game.player), REACH);
    game.mining = null;
    game.run.total = 10;
    game.run.score = 480;
    game.run.message = '';
    game.run.messageTime = 0;
    game.run.stock[LOAM] = 6;
    game.run.stock[CHALK] = 3;
    game.run.stock[SOOT] = 2;
    game.run.slot = 1;
    game.run.time = 78;
  }
  if (shot === 'build') {
    // From the shelf's south rim, far enough back that the whole inverted island hangs in frame with
    // sky around it: the crust spans the top of the card, the chalk deck hangs off its underside with a
    // wall climbing back to the crust, and the mined pocket sits in the floor crust below. That
    // distance is the point — up close the island is a ceiling and its rim runs off the top edge.
    game.player.upSign = 1;
    game.player.pos = { x: 24.5, y: FLOOR_TOP + 1.05, z: 62 };
    game.player.yaw = 0;
    game.player.pitch = 0.36;
    // The whole build still is lit like the title card: the far crust and the deck would otherwise
    // read as near-black silhouettes against the night.
    game.brightStill = true;
    // A warm rim from under the inverted island, so the crust's underside edge separates from the
    // sky it is drawn against instead of melting into it. Only this still asks for it.
    game.rimStill = true;
    game.player.vel = { x: 0, y: 0, z: 0 };
    game.player.onGround = true;

    // The pocket: a seven-by-six shaft three blocks down through the loam crust, so the pit reads as
    // a mined hole in the foreground with broken walls instead of a single dark tile.
    for (let x = 26; x <= 32; x += 1) {
      for (let z = 27; z <= 32; z += 1) {
        for (let y = FLOOR_TOP; y >= FLOOR_TOP - 2; y -= 1) game.world.set(x, y, z, AIR);
      }
    }

    // The deck: eleven by eleven, two deep, hung under the middle of the inverted island so it sits
    // square in the new framing. A broad chalk wall stands on its south edge and climbs the whole way
    // to the crust, so the pale deck and wall read as one build hanging off the inverted island
    // instead of a slab adrift in the gap.
    const placed = [];
    for (let x = 29; x <= 39; x += 1) {
      for (let z = 24; z <= 34; z += 1) placed.push([x, 30, z], [x, 31, z]);
    }
    for (let x = 29; x <= 34; x += 1) {
      for (let z = 32; z <= 33; z += 1) {
        for (let y = 32; y <= 43; y += 1) placed.push([x, y, z]);
      }
    }
    for (const [x, y, z] of placed) {
      if (game.world.get(x, y, z) === AIR) game.world.set(x, y, z, CHALK);
    }
    // The deck is seen from underneath here, so its lowest course gets a pale edge outline: the
    // planks then read against the crust instead of dissolving into it.
    game.deckCells = placed.filter(([, y]) => y === 30);
    game.target = null;
    game.mining = null;
    const { run } = game;
    run.stock[LOAM] = 5;
    run.stock[CHALK] = 3;
    run.stock[SOOT] = 1;
    run.slot = 1;
    run.glimmers = 6;
    run.score = 540;
    run.time = 64;
    run.message = '';
    run.messageTime = 0;
  }
  if (shot === 'end') {
    // The card reads best over the throat, not a flat patch of crust: stand back on the shelf and
    // look across the gap, so both islands and the anchor's shaft frame the tally.
    game.player.pos = { x: 28.5, y: 21.05, z: 40 };
    game.player.vel = { x: 0, y: 0, z: 0 };
    game.player.onGround = true;
    game.player.yaw = 0.35;
    game.player.pitch = 0.2;
    // Lit like the title card: the freed shelf and the inverted island both have to read behind the
    // tally, not sit as near-black silhouettes around it.
    game.brightStill = true;
    const { run } = game;
    run.stock[LOAM] = 4;
    run.stock[CHALK] = 2;
    run.stock[SOOT] = 1;
    run.slot = 0;
    run.glimmers = run.total;
    run.time = 96;
    run.best = 96;
    run.score = run.total * GLIMMER_SCORE + Math.max(0, 400 - Math.floor(run.time) * 2);
    run.mode = MODE.WON;
    hud.fillEnd(game);
    hud.showEnd(MODE.WON);
  }
}

// The title is up at boot, so the HUD waits behind it until the first run starts.
hud.showTitle(true);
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

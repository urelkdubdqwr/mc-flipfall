// Meshing and drawing: one three.js scene holding instanced cubes for every block face you can see,
// an octahedron for each anchor crystal, a wireframe box around whatever you are pointed at, and a
// seeded starfield behind the islands. The scene is rebuilt only when the world's version changes.
import * as THREE from 'three';
import {
  ANCHOR, BLOCK, BLOCK_IDS, CENTER_X, CENTER_Z, CHALK, FOG_COLOR, GLIMMER, LOAM, SKY_BOTTOM, SKY_GLOW,
  SKY_LOW, SKY_MID, SKY_TOP, SOOT,
} from './config.js';
import { eyeOf, lookOf, upOf } from './player.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * A vertical sky gradient drawn once into a canvas texture: no image file, no request. The glow stop
 * sits just under the islands' horizon, so the darkness above washes to a rose band behind them
 * instead of ending in a flat navy wall.
 */
function skyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const paint = canvas.getContext('2d');
  const gradient = paint.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, SKY_TOP);
  gradient.addColorStop(0.44, SKY_MID);
  gradient.addColorStop(0.72, SKY_LOW);
  gradient.addColorStop(0.88, SKY_GLOW);
  gradient.addColorStop(1, SKY_BOTTOM);
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A deterministic 0..1 hash per cell, so a rebuild keeps every block the colour it had. */
function cellTint(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return 0.84 + (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 0.3;
}

function buildMaterials() {
  const materials = {};
  for (const id of BLOCK_IDS) {
    const kind = BLOCK[id];
    materials[id] = new THREE.MeshLambertMaterial({
      color: kind.color,
      emissive: kind.glow || kind.anchor ? kind.color : 0x000000,
      emissiveIntensity: kind.glow ? 0.85 : 0.35,
    });
  }
  return materials;
}

export function createRenderer(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  // Light fog on the horizon colour: it softens the far crusts without turning them to ink.
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0085);

  const camera = new THREE.PerspectiveCamera(74, 1, 0.06, 420);
  // The camera sits in the scene so the held pick and the lamp parented to it get drawn too.
  scene.add(camera);

  // A small warm lamp at the eye: the blocks right in front of you lift out of the fog, so the
  // foreground reads at a glance while the far crust keeps fading into the horizon.
  const lamp = new THREE.PointLight(0xffd9b0, 14, 18, 2);
  lamp.position.set(0, 0, -3);
  camera.add(lamp);

  // Plenty of fill so both islands read: a cool sky bounce, warm ground bounce, a flat ambient
  // floor under it all, and one warm key from above plus a cool one from below (the crust you see
  // after a flip is a ceiling, so it needs its own light).
  scene.add(new THREE.AmbientLight(0x8fa2d8, 0.75));
  scene.add(new THREE.HemisphereLight(0xbfd6ff, 0x584a6b, 1.35));
  const sun = new THREE.DirectionalLight(0xffe1b8, 1.55);
  sun.position.set(38, 74, 22);
  scene.add(sun);
  const under = new THREE.DirectionalLight(0x8ea6ff, 1.1);
  under.position.set(26, -64, 34);
  scene.add(under);

  // Stars: a shell of points far enough out that the islands never touch them.
  const starGeometry = new THREE.BufferGeometry();
  const stars = new Float32Array(700 * 3);
  for (let i = 0; i < 700; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(1 - Math.random() * 2);
    const radius = 150 + Math.random() * 90;
    stars[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    stars[i * 3 + 1] = Math.cos(phi) * radius;
    stars[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
  }
  starGeometry.setAttribute('position', new THREE.BufferAttribute(stars, 3));
  const starField = new THREE.Points(starGeometry, new THREE.PointsMaterial({
    color: 0xdfe6ff, size: 1.25, sizeAttenuation: true, fog: false,
  }));
  scene.add(starField);

  const materials = buildMaterials();
  const blockGroup = new THREE.Group();
  scene.add(blockGroup);

  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  // A soft additive halo per glimmer block, so the ore reads as a glowing crystal, not a flat tile.
  function glowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const paint = canvas.getContext('2d');
    const radial = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    radial.addColorStop(0, 'rgba(255, 226, 176, 0.95)');
    radial.addColorStop(0.35, 'rgba(255, 190, 110, 0.5)');
    radial.addColorStop(1, 'rgba(255, 170, 80, 0)');
    paint.fillStyle = radial;
    paint.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }
  const glowMaterial = new THREE.SpriteMaterial({
    map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const glows = [];
  const glowGroup = new THREE.Group();
  scene.add(glowGroup);

  const crystals = [];
  const crystalGeometry = new THREE.OctahedronGeometry(0.85, 0);
  const crystalMaterial = new THREE.MeshStandardMaterial({
    color: 0x9ffcf0, emissive: 0x3de7dc, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.1,
  });

  // Short-lived cubes flung from a block as it breaks, and a flash of light at the anchor.
  const burstGeometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const bursts = [];
  const burstGroup = new THREE.Group();
  scene.add(burstGroup);

  // The crystal's light shaft: a soft aqua column billboarded at the anchor, so it reads the same
  // from either side of a flip and never shows an edge where it ends.
  function shaftTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const paint = canvas.getContext('2d');
    const radial = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    radial.addColorStop(0, 'rgba(198,255,248,0.85)');
    radial.addColorStop(0.4, 'rgba(110,240,226,0.35)');
    radial.addColorStop(1, 'rgba(80,220,210,0)');
    paint.fillStyle = radial;
    paint.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }
  const shaftMaterial = new THREE.SpriteMaterial({
    map: shaftTexture(), color: 0xffffff, transparent: true, opacity: 0.34,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });

  // The held pick: a chalk head on a loam handle, parented to the camera and drawn over the world
  // (no depth test) so it never cuts into a block. It bobs while you stand and swings as you mine.
  function createPick() {
    const handleMaterial = new THREE.MeshLambertMaterial({
      color: 0x7d6a4a, emissive: 0x2a2115, emissiveIntensity: 0.6,
    });
    const headMaterial = new THREE.MeshLambertMaterial({
      color: 0x978d79, emissive: 0x12413e, emissiveIntensity: 0.22,
    });
    for (const material of [handleMaterial, headMaterial]) {
      material.depthTest = false;
      material.fog = false;
    }
    const group = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.98, 0.07), handleMaterial);
    handle.position.y = 0.1;
    group.add(handle);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.11), headMaterial);
    head.position.y = 0.62;
    group.add(head);
    // The two tips angle down off the bar, so the head reads as a pick and not a mallet.
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.11), headMaterial);
      tip.position.set(side * 0.24, 0.53, 0);
      tip.rotation.z = side * 0.5;
      group.add(tip);
    }
    group.traverse((child) => { child.renderOrder = 20; });
    group.position.set(0.86, -0.7, -1);
    group.rotation.set(0.18, -0.38, 0.34);
    group.scale.setScalar(0.27);
    return group;
  }
  const pick = createPick();
  pick.visible = false;
  camera.add(pick);

  // The throat between the islands, dressed: slow-tumbling rocks, a warm dust field and streaks that
  // run along the player's own up, so a fall reads as motion whichever way gravity points.
  const GAP = { x0: 13, x1: 35, y0: 22, y1: 43, z0: 13, z1: 35 };
  const rocks = [];
  const rockGroup = new THREE.Group();
  scene.add(rockGroup);
  let debrisBuilt = false;

  function buildDebris(world) {
    debrisBuilt = true;
    const shades = [BLOCK[LOAM].color, BLOCK[CHALK].color, BLOCK[SOOT].color];
    for (let i = 0; i < 34; i += 1) {
      // The first few are whole blocks drifting in the throat, the rest pebbles and rubble.
      const big = i < 10;
      let at = null;
      for (let tries = 0; tries < 40 && !at; tries += 1) {
        const spot = {
          x: (big ? 15 : GAP.x0) + Math.random() * ((big ? 33 : GAP.x1) - (big ? 15 : GAP.x0)),
          y: GAP.y0 + Math.random() * (GAP.y1 - GAP.y0),
          z: (big ? 10 : GAP.z0) + Math.random() * ((big ? 30 : GAP.z1) - (big ? 10 : GAP.z0)),
        };
        // Keep the anchor column clear: the crystals and their shafts are the way through.
        if (Math.hypot(spot.x - CENTER_X, spot.z - CENTER_Z) < 3.5) continue;
        if (world.solid(Math.floor(spot.x), Math.floor(spot.y), Math.floor(spot.z))) continue;
        at = spot;
      }
      if (!at) continue;
      const size = big ? 0.7 + Math.random() * 0.8 : 0.14 + Math.random() * 0.24;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshLambertMaterial({
        color: new THREE.Color(shades[i % shades.length]).multiplyScalar(0.55 + Math.random() * 0.4),
        emissive: 0x120f1c, emissiveIntensity: 0.45,
      }));
      mesh.position.set(at.x, at.y, at.z);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      mesh.userData.spin = { x: (Math.random() - 0.5) * (big ? 0.35 : 0.9), y: (Math.random() - 0.5) * 0.9 };
      mesh.userData.rise = big ? 0.35 + Math.random() * 0.5 : 0.5 + Math.random() * 1.4;
      rockGroup.add(mesh);
      rocks.push(mesh);
    }
  }

  const DUST_COUNT = 320;
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i += 1) {
    dustPositions[i * 3] = GAP.x0 + Math.random() * (GAP.x1 - GAP.x0);
    dustPositions[i * 3 + 1] = GAP.y0 + Math.random() * (GAP.y1 - GAP.y0);
    dustPositions[i * 3 + 2] = GAP.z0 + Math.random() * (GAP.z1 - GAP.z0);
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
    color: 0xffd9a8, size: 0.15, sizeAttenuation: true, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  dust.frustumCulled = false;
  scene.add(dust);

  const STREAK_COUNT = 84;
  const streakPositions = new Float32Array(STREAK_COUNT * 6);
  const streaks = [];
  for (let i = 0; i < STREAK_COUNT; i += 1) {
    streaks.push({
      x: GAP.x0 + Math.random() * (GAP.x1 - GAP.x0),
      y: GAP.y0 + Math.random() * (GAP.y1 - GAP.y0),
      z: GAP.z0 + Math.random() * (GAP.z1 - GAP.z0),
      length: 0.7 + Math.random() * 2.0,
      speed: 5 + Math.random() * 9,
    });
  }
  // A streak is bright at its leading end and dark at its tail: additive blending makes the tail
  // vanish, so a captured frame still shows which way the air is rushing.
  const streakColors = new Float32Array(STREAK_COUNT * 6);
  for (let i = 0; i < STREAK_COUNT; i += 1) {
    streakColors.set([0.95, 0.7, 0.44, 0.03, 0.03, 0.05], i * 6);
  }
  const streakGeometry = new THREE.BufferGeometry();
  const streakAttribute = new THREE.BufferAttribute(streakPositions, 3);
  streakGeometry.setAttribute('position', streakAttribute);
  streakGeometry.setAttribute('color', new THREE.BufferAttribute(streakColors, 3));
  const streakField = new THREE.LineSegments(streakGeometry, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false,
  }));
  streakField.frustumCulled = false;
  scene.add(streakField);

  let version = -1;
  let lastWorld = null;
  let time = 0;

  function rebuild(world) {
    for (const mesh of blockGroup.children) mesh.dispose();
    blockGroup.clear();

    // One pass over the grid: only cells with an exposed face become cubes, bucketed per block kind.
    const visible = new Map();
    for (let y = 0; y < world.height; y += 1) {
      for (let z = 0; z < world.depth; z += 1) {
        for (let x = 0; x < world.width; x += 1) {
          const id = world.get(x, y, z);
          if (id === 0 || BLOCK[id].anchor) continue;
          const open = !world.solid(x + 1, y, z) || !world.solid(x - 1, y, z)
            || !world.solid(x, y + 1, z) || !world.solid(x, y - 1, z)
            || !world.solid(x, y, z + 1) || !world.solid(x, y, z - 1);
          if (!open) continue;
          let bucket = visible.get(id);
          if (!bucket) {
            bucket = [];
            visible.set(id, bucket);
          }
          bucket.push([x, y, z]);
        }
      }
    }

    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    for (const [id, spots] of visible) {
      const mesh = new THREE.InstancedMesh(BOX, materials[id], spots.length);
      spots.forEach(([x, y, z], i) => {
        matrix.makeTranslation(x + 0.5, y + 0.5, z + 0.5);
        mesh.setMatrixAt(i, matrix);
        tint.setHex(BLOCK[id].color).multiplyScalar(cellTint(x, y, z));
        mesh.setColorAt(i, tint);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      blockGroup.add(mesh);
    }

    glowGroup.clear();
    glows.length = 0;
    for (const spot of visible.get(GLIMMER) ?? []) {
      const halo = new THREE.Sprite(glowMaterial.clone());
      halo.position.set(spot[0] + 0.5, spot[1] + 0.5, spot[2] + 0.5);
      halo.scale.set(3.2, 3.2, 1);
      glowGroup.add(halo);
      glows.push(halo);
    }

    for (const crystal of crystals) {
      scene.remove(crystal.mesh);
      scene.remove(crystal.light);
      scene.remove(crystal.beam);
      scene.remove(crystal.halo);
    }
    crystals.length = 0;
    for (const anchor of world.anchors) {
      const mesh = new THREE.Mesh(crystalGeometry, crystalMaterial);
      mesh.position.set(anchor.cell.x + 0.5, anchor.cell.y + 0.5, anchor.cell.z + 0.5);
      scene.add(mesh);
      const light = new THREE.PointLight(0x6ff0e2, 14, 15, 2);
      light.position.copy(mesh.position);
      scene.add(light);
      // The shaft reaches from the crystal into the throat: up from the floor anchor, down from the
      // hanging one.
      const fromFloor = anchor.from === 'down';
      const beam = new THREE.Sprite(shaftMaterial);
      beam.position.set(mesh.position.x, mesh.position.y + (fromFloor ? 5.4 : -5.4), mesh.position.z);
      beam.scale.set(4.2, 13, 1);
      scene.add(beam);
      const halo = new THREE.Sprite(glowMaterial.clone());
      halo.material.color.setHex(0x9ffcf0);
      halo.material.opacity = 0.45;
      halo.scale.set(4.5, 4.5, 1);
      halo.position.copy(mesh.position);
      scene.add(halo);
      crystals.push({ mesh, light, beam, halo, baseY: mesh.position.y, anchor });
    }
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  /**
   * Throw a few tinted cubes out of a broken block. A still scene holds them where they landed, so
   * a staged screenshot keeps its shards however long the capture takes.
   */
  function burst(cell, color) {
    const hold = options.still === true;
    for (let i = 0; i < 7; i += 1) {
      const piece = new THREE.Mesh(burstGeometry, new THREE.MeshLambertMaterial({
        color: new THREE.Color(color).multiplyScalar(0.8 + Math.random() * 0.4),
      }));
      piece.position.set(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
      piece.userData.vel = {
        x: (Math.random() - 0.5) * 3.4,
        y: (Math.random() - 0.2) * 3.4,
        z: (Math.random() - 0.5) * 3.4,
      };
      piece.userData.life = 0.55 + Math.random() * 0.2;
      if (hold) {
        // Advance the shard a random slice into its flight, then leave it there.
        const along = 0.06 + Math.random() * 0.22;
        piece.position.x += piece.userData.vel.x * along;
        piece.position.y += piece.userData.vel.y * along;
        piece.position.z += piece.userData.vel.z * along;
        piece.userData.held = true;
      }
      burstGroup.add(piece);
      bursts.push(piece);
    }
  }

  function draw(game) {
    const { world, player } = game;
    time += game.frameTime ?? 0;

    if (lastWorld !== world || version !== world.version) {
      rebuild(world);
      lastWorld = world;
      version = world.version;
    }

    const eye = eyeOf(player);
    const look = lookOf(player);
    const up = upOf(player);
    // A staged still can hold the camera part-way through the flip's roll: `cameraRoll` is the angle
    // from upright toward the player's own up, so the play shot shows the roll while it happens.
    if (game.cameraRoll !== undefined) {
      const sin = Math.sin(game.cameraRoll);
      up.x = Math.cos(player.yaw) * sin;
      up.y = Math.cos(game.cameraRoll);
      up.z = -Math.sin(player.yaw) * sin;
    }
    const jolt = (game.shake ?? 0) * 0.14;
    const ex = eye.x + (Math.random() - 0.5) * jolt;
    const ey = eye.y + (Math.random() - 0.5) * jolt;
    const ez = eye.z + (Math.random() - 0.5) * jolt;
    camera.position.set(ex, ey, ez);
    camera.up.set(up.x, up.y, up.z);
    camera.lookAt(ex + look.x, ey + look.y, ez + look.z);

    for (const halo of glows) {
      halo.material.opacity = 0.62 + Math.sin(time * 2.2 + halo.position.x) * 0.12;
    }

    for (const crystal of crystals) {
      crystal.mesh.rotation.y = time * 0.9;
      crystal.mesh.rotation.x = Math.sin(time * 0.7) * 0.25;
      crystal.mesh.position.y = crystal.baseY + Math.sin(time * 1.6) * 0.06;
      crystal.light.intensity = 12 + Math.sin(time * 3) * 3;
      crystal.halo.material.opacity = 0.38 + Math.sin(time * 2.4 + crystal.baseY) * 0.09;
    }
    shaftMaterial.opacity = 0.42 + Math.sin(time * 1.8) * 0.07;

    // The pick shows wherever the player is the one looking: not behind the title or the end card.
    const playing = game.run.mode === 'play' || game.run.mode === 'paused';
    pick.visible = playing;
    if (playing) {
      const swing = game.mining ? Math.sin(time * 26) * 0.1 : 0;
      pick.position.y = -0.7 + Math.sin(time * 1.7) * 0.008 - swing * 0.03;
      pick.position.x = 0.86 + Math.sin(time * 1.1) * 0.006;
      pick.rotation.z = 0.34 + Math.sin(time * 1.7) * 0.01 + swing;
    }

    // Everything inside the throat streams the way a fall feels: along the player's own up, so the
    // rubble, dust and streaks all rush the other way while gravity carries you through.
    if (!debrisBuilt) buildDebris(world);
    const dt = game.frameTime ?? 0;
    const lift = player.upSign;
    for (const rock of rocks) {
      rock.position.y += lift * rock.userData.rise * dt;
      rock.rotation.x += rock.userData.spin.x * dt;
      rock.rotation.y += rock.userData.spin.y * dt;
      if (rock.position.y > GAP.y1) rock.position.y = GAP.y0;
      else if (rock.position.y < GAP.y0) rock.position.y = GAP.y1;
    }
    const dustAt = dustGeometry.attributes.position.array;
    for (let i = 0; i < DUST_COUNT; i += 1) {
      dustAt[i * 3 + 1] += lift * (2.4 + (i % 7) * 0.4) * dt;
      if (dustAt[i * 3 + 1] > GAP.y1) dustAt[i * 3 + 1] = GAP.y0;
      else if (dustAt[i * 3 + 1] < GAP.y0) dustAt[i * 3 + 1] = GAP.y1;
    }
    dustGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < STREAK_COUNT; i += 1) {
      const streak = streaks[i];
      streak.y += lift * streak.speed * dt;
      if (streak.y > GAP.y1) streak.y = GAP.y0;
      else if (streak.y < GAP.y0) streak.y = GAP.y1;
      const at = i * 6;
      streakPositions[at] = streak.x;
      streakPositions[at + 1] = streak.y;
      streakPositions[at + 2] = streak.z;
      streakPositions[at + 3] = streak.x;
      streakPositions[at + 4] = streak.y - lift * streak.length;
      streakPositions[at + 5] = streak.z;
    }
    streakAttribute.needsUpdate = true;

    if (game.target && game.target.block) {
      highlight.visible = true;
      // Amber while the pick is working, so a still shows which block is under it.
      highlight.material.color.setHex(game.mining ? 0xffb45e : 0xffffff);
      highlight.position.set(game.target.cell.x + 0.5, game.target.cell.y + 0.5, game.target.cell.z + 0.5);
    } else {
      highlight.visible = false;
    }

    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const piece = bursts[i];
      const vel = piece.userData.vel;
      const age = piece.userData.held ? 0 : (game.frameTime ?? 0);
      piece.userData.life -= age;
      if (piece.userData.life <= 0) {
        burstGroup.remove(piece);
        piece.material.dispose();
        bursts.splice(i, 1);
        continue;
      }
      vel.y -= 16 * age;
      piece.position.x += vel.x * age;
      piece.position.y += vel.y * age;
      piece.position.z += vel.z * age;
      piece.scale.setScalar(Math.max(0.2, piece.userData.life * 1.6));
    }

    renderer.render(scene, camera);
  }

  return { draw, burst, resize, scene, camera, renderer };
}

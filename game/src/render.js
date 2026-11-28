// Meshing and drawing: one three.js scene holding instanced cubes for every block face you can see,
// an octahedron for each anchor crystal, a wireframe box around whatever you are pointed at, and a
// seeded starfield behind the islands. The scene is rebuilt only when the world's version changes.
import * as THREE from 'three';
import {
  ANCHOR, BLOCK, BLOCK_IDS, FOG_COLOR, GLIMMER, SKY_BOTTOM, SKY_LOW, SKY_MID, SKY_TOP,
} from './config.js';
import { eyeOf, lookOf, upOf } from './player.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);

/** A vertical sky gradient drawn once into a canvas texture: no image file, no request. */
function skyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const paint = canvas.getContext('2d');
  const gradient = paint.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, SKY_TOP);
  gradient.addColorStop(0.46, SKY_MID);
  gradient.addColorStop(0.78, SKY_LOW);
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
    color: 0xdfe6ff, size: 1.5, sizeAttenuation: true, fog: false,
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
  const crystalGeometry = new THREE.OctahedronGeometry(0.58, 0);
  const crystalMaterial = new THREE.MeshStandardMaterial({
    color: 0x9ffcf0, emissive: 0x3de7dc, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.1,
  });

  // Short-lived cubes flung from a block as it breaks, and a flash of light at the anchor.
  const burstGeometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const bursts = [];
  const burstGroup = new THREE.Group();
  scene.add(burstGroup);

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
    }
    crystals.length = 0;
    for (const anchor of world.anchors) {
      const mesh = new THREE.Mesh(crystalGeometry, crystalMaterial);
      mesh.position.set(anchor.cell.x + 0.5, anchor.cell.y + 0.5, anchor.cell.z + 0.5);
      scene.add(mesh);
      const light = new THREE.PointLight(0x6ff0e2, 14, 15, 2);
      light.position.copy(mesh.position);
      scene.add(light);
      crystals.push({ mesh, light, baseY: mesh.position.y, anchor });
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
    }

    if (game.target && game.target.block) {
      highlight.visible = true;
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

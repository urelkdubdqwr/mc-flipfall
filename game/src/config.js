// Flipfall's numbers and block kinds: how big the voxel grid is, where the two islands sit in it,
// what each block looks like and costs to mine, and the movement and scoring the player feels.

export const STEP = 1 / 60;

export const WORLD = { width: 48, height: 64, depth: 48 };
export const CENTER_X = 24;
export const CENTER_Z = 24;
export const ISLAND_RADIUS = 17.5;

// The lower island's topmost solid cell, and the inverted island's lowest solid cell (the crust you
// walk on once gravity has flipped).
export const FLOOR_TOP = 20;
export const CEIL_SKIN = 44;

export const AIR = 0;
export const LOAM = 1;
export const CHALK = 2;
export const SOOT = 3;
export const ROOT = 4;
export const GLIMMER = 5;
export const ANCHOR = 6;

// `mine` is seconds of holding to break the block; Rootbind and the anchor crystal never break.
export const BLOCK = {
  [LOAM]: { name: 'Loam', color: 0x6e8450, mine: 0.3, placeable: true, slot: 1 },
  [CHALK]: { name: 'Chalk', color: 0xcfc6ac, mine: 0.45, placeable: true, slot: 2 },
  [SOOT]: { name: 'Sootstone', color: 0x4b4356, mine: 0.8, placeable: true, slot: 3 },
  [ROOT]: { name: 'Rootbind', color: 0x271f2e, mine: Infinity, placeable: false },
  [GLIMMER]: { name: 'Glimmer', color: 0xffb45e, mine: 0.25, placeable: false, glow: true },
  [ANCHOR]: { name: 'Anchor', color: 0x6ff0e2, mine: Infinity, placeable: false, anchor: true },
};

export const BLOCK_IDS = [LOAM, CHALK, SOOT, ROOT, GLIMMER, ANCHOR];

export const HOTBAR = [LOAM, CHALK, SOOT];

export const BODY = { height: 1.75, half: 0.3 };
export const EYE = 1.6;
export const WALK_SPEED = 5.2;
export const JUMP_SPEED = 8.2;
export const GRAVITY = 26;
export const MAX_FALL = 44;
export const REACH = 5.6;
export const TURN_SPEED = 0.0022;

export const FLIP_COOLDOWN = 1.2;
export const GLIMMER_SCORE = 120;
export const FALL_PENALTY = 150;
export const GRIP_MAX = 3;

export const VOID_LOW = 3;
export const VOID_HIGH = 61;

// A twilight sky: deep indigo overhead washing to a rose horizon, with the fog sitting on that
// horizon colour so the far crusts fade out instead of going black.
export const SKY_TOP = '#111a3e';
export const SKY_MID = '#283364';
export const SKY_LOW = '#4c4370';
export const SKY_GLOW = '#8c6278';
export const SKY_BOTTOM = '#9c737f';
export const FOG_COLOR = 0x433a60;
export const STORAGE_KEY = 'flipfall.best';

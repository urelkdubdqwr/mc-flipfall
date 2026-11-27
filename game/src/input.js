// Input: keyboard and mouse, with pointer lock on the canvas. The loop asks for this frame's look
// delta, whether a dig is held and how many places were clicked, rather than listening to events itself.
import { TURN_SPEED } from './config.js';

const MOVE_KEYS = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

export function createInput(canvas, onClickStart) {
  const held = new Set();
  let lookX = 0;
  let lookY = 0;
  let digHeld = false;
  let places = 0;
  let hotbarPick = -1;
  let confirm = false;
  let locked = false;

  const onKeyDown = (event) => {
    if (MOVE_KEYS[event.code]) {
      held.add(MOVE_KEYS[event.code]);
      event.preventDefault();
    }
    if (event.code === 'Space') {
      held.add('jump');
      event.preventDefault();
    }
    if (event.code === 'Enter') confirm = true;
    if (event.code === 'Digit1') hotbarPick = 0;
    if (event.code === 'Digit2') hotbarPick = 1;
    if (event.code === 'Digit3') hotbarPick = 2;
    if (event.code === 'KeyR') confirm = true;
  };
  const onKeyUp = (event) => {
    if (MOVE_KEYS[event.code]) held.delete(MOVE_KEYS[event.code]);
    if (event.code === 'Space') held.delete('jump');
  };
  const onMouseDown = (event) => {
    if (!locked) {
      canvas.requestPointerLock?.();
      return;
    }
    if (event.button === 0) digHeld = true;
    if (event.button === 2) places += 1;
  };
  const onMouseUp = (event) => {
    if (event.button === 0) digHeld = false;
  };
  const onMouseMove = (event) => {
    if (!locked) return;
    lookX += event.movementX;
    lookY += event.movementY;
  };
  const onPointerLockChange = () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      held.clear();
      digHeld = false;
    }
    onClickStart?.(locked);
  };
  const onContextMenu = (event) => event.preventDefault();

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  canvas.addEventListener('contextmenu', onContextMenu);

  return {
    get locked() {
      return locked;
    },
    lock() {
      canvas.requestPointerLock?.();
    },
    /** Camera turn since the last frame, in radians. */
    takeLook() {
      const turn = { yaw: lookX * TURN_SPEED, pitch: lookY * TURN_SPEED };
      lookX = 0;
      lookY = 0;
      return turn;
    },
    move() {
      return {
        forward: (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0),
        strafe: (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0),
        jump: held.has('jump'),
      };
    },
    get digging() {
      return digHeld;
    },
    takePlaces() {
      const count = places;
      places = 0;
      return count;
    },
    takeSlot() {
      const pick = hotbarPick;
      hotbarPick = -1;
      return pick;
    },
    takeConfirm() {
      const pressed = confirm;
      confirm = false;
      return pressed;
    },
  };
}

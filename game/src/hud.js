// The HUD: glimmer count, score, grip pips, clock, hotbar and the title and end screens. It only
// writes to the DOM when a value actually changes, and it owns every overlay the player reads.
import { ANCHOR, BLOCK, FLIP_COOLDOWN, GRIP_MAX, HOTBAR } from './config.js';
import { MODE } from './game.js';

function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function createHud() {
  const $ = (id) => document.getElementById(id);
  const glimmers = $('glimmers');
  const total = $('glimmer-total');
  const score = $('score');
  const time = $('clock');
  const grip = $('grip');
  const toast = $('toast');
  const title = $('title');
  const end = $('end');
  const endName = $('end-name');
  const endLine = $('end-line');
  const endScore = $('end-score');
  const endTime = $('end-time');
  const endBest = $('end-best');
  const flipBar = $('flip-bar');
  const flipFill = $('flip-fill');
  const goalFill = $('goal-fill');
  const goalText = $('goal-text');
  const anchorHint = $('anchor-hint');
  const hudRoot = $('hud');
  const gravity = $('gravity');
  const gravityText = $('gravity-text');
  const heldSwatch = $('held-swatch');
  const heldName = $('held-name');
  const heldCount = $('held-count');
  const mineBar = $('mine-bar');
  const mineFill = $('mine-fill');

  const pips = [];
  for (let i = 0; i < GRIP_MAX; i += 1) {
    const pip = document.createElement('span');
    pip.className = 'pip';
    grip.append(pip);
    pips.push(pip);
  }

  const slots = HOTBAR.map((id, index) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.dataset.kind = String(id);
    slot.innerHTML = `<span class="key">${index + 1}</span><span class="swatch"></span>`
      + `<span class="name">${BLOCK[id].name}</span><span class="count">0</span>`;
    slot.querySelector('.swatch').style.background = `#${BLOCK[id].color.toString(16).padStart(6, '0')}`;
    $('hotbar').append(slot);
    return { element: slot, count: slot.querySelector('.count'), value: -1 };
  });

  let lastGlimmers = -1;
  let lastTotal = -1;
  let lastScore = -1;
  let lastClock = '';
  let lastGrip = -1;
  let lastSlot = -1;
  let lastToast = '';
  let lastGoal = '';
  let lastAnchor = false;
  let lastInverted = null;
  let lastHeld = -1;
  let lastHeldCount = -1;
  let lastMining = null;

  return {
    update(game) {
      const { run } = game;
      if (run.glimmers !== lastGlimmers) {
        glimmers.textContent = String(run.glimmers);
        lastGlimmers = run.glimmers;
      }
      if (run.total !== lastTotal) {
        total.textContent = String(run.total);
        lastTotal = run.total;
      }
      if (run.score !== lastScore) {
        score.textContent = String(run.score);
        lastScore = run.score;
      }
      const shown = clock(run.time);
      if (shown !== lastClock) {
        time.textContent = shown;
        lastClock = shown;
      }
      if (run.grip !== lastGrip) {
        pips.forEach((pip, i) => pip.classList.toggle('spent', i >= run.grip));
        grip.classList.toggle('low', run.grip <= 1);
        lastGrip = run.grip;
      }
      if (run.slot !== lastSlot) {
        slots.forEach((slot, i) => slot.element.classList.toggle('active', i === run.slot));
        lastSlot = run.slot;
      }
      slots.forEach((slot, i) => {
        const value = run.stock[HOTBAR[i]] ?? 0;
        if (value !== slot.value) {
          slot.count.textContent = String(value);
          slot.element.classList.toggle('empty', value === 0);
          slot.value = value;
        }
      });
      const remaining = Math.max(0, run.total - run.glimmers);
      const goal = `${run.total > 0 ? Math.round((run.glimmers / run.total) * 100) : 0}%`;
      if (goal !== lastGoal) {
        goalFill.style.width = goal;
        lastGoal = goal;
      }
      const goalWord = run.total === 0
        ? 'No glimmers to find'
        : remaining === 0
          ? 'All glimmers carried out'
          : `Carry every glimmer out · ${remaining} left`;
      if (goalWord !== goalText.textContent) goalText.textContent = goalWord;
      const inverted = game.player.upSign === -1;
      if (inverted !== lastInverted) {
        gravity.classList.toggle('inverted', inverted);
        gravityText.textContent = inverted ? 'Inverted' : 'Normal';
        lastInverted = inverted;
      }
      const held = HOTBAR[run.slot] ?? HOTBAR[0];
      if (held !== lastHeld) {
        heldSwatch.style.background = `#${BLOCK[held].color.toString(16).padStart(6, '0')}`;
        heldName.firstChild.textContent = BLOCK[held].name;
        lastHeld = held;
      }
      const heldValue = run.stock[held] ?? 0;
      if (heldValue !== lastHeldCount) {
        heldCount.textContent = `×${heldValue}`;
        lastHeldCount = heldValue;
      }
      const progress = game.mining ? Math.min(1, game.mining.progress) : 0;
      if (progress !== lastMining) {
        mineBar.classList.toggle('shown', progress > 0);
        mineFill.style.width = `${Math.round(progress * 100)}%`;
        lastMining = progress;
      }
      const nearAnchor = run.mode === MODE.PLAY && game.target?.block === ANCHOR;
      if (nearAnchor !== lastAnchor) {
        anchorHint.classList.toggle('shown', nearAnchor);
        lastAnchor = nearAnchor;
      }
      const text = run.message;
      if (text !== lastToast) {
        toast.textContent = text;
        toast.classList.toggle('shown', text !== '');
        lastToast = text;
      }
      if (game.flip.cooldown > 0) {
        flipBar.classList.add('shown');
        flipFill.style.transform = `scaleX(${1 - game.flip.cooldown / FLIP_COOLDOWN})`;
      } else {
        flipBar.classList.remove('shown');
      }
    },

    showTitle(visible) {
      title.classList.toggle('hidden', !visible);
      hudRoot.classList.toggle('title-mode', visible);
    },

    showEnd(mode) {
      const over = mode === MODE.WON || mode === MODE.LOST;
      end.classList.toggle('hidden', !over);
      // The end card is a clean tally: the holding strip and hotbar would sit under its copy.
      hudRoot.classList.toggle('end-mode', over);
    },

    fillEnd(game) {
      const won = game.run.mode === MODE.WON;
      endName.textContent = won ? 'The dark lets go' : 'The grip fails';
      endLine.textContent = won
        ? `${game.run.glimmers} glimmers carried out of ${game.run.total}. The islands can rest.`
        : `You fell ${game.run.falls} ${game.run.falls === 1 ? 'time' : 'times'} and the void kept you.`;
      endScore.textContent = String(game.run.score);
      endTime.textContent = clock(game.run.time);
      endBest.textContent = game.run.best > 0 ? clock(game.run.best) : '—';
    },

    toast(text) {
      lastToast = text;
      toast.textContent = text;
      toast.classList.add('shown');
    },
  };
}

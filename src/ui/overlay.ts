// The HTML layer over the 3D scene: menus, HUD, banners and flashes.

import { COLORS, CONFIG, type ColorId } from '../config';
import type { ControlMode } from '../input/types';
import type { RunState } from '../game/rules';
import { multiplier } from '../game/rules';

export type ScreenId = 'menu' | 'how' | 'install' | 'pause' | 'over' | null;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const MODES: ControlMode[] = ['keyboard', 'mouse', 'touch', 'gamepad'];

export const MODE_HINTS: Record<ControlMode, string> = {
  keyboard: '← → to change lanes',
  mouse: 'Move the mouse left and right to steer',
  touch: 'Tap the arrows to change lanes',
  gamepad: 'D-pad, left stick or bumpers to change lanes',
};

export interface OverlayActions {
  play(): void;
  selectMode(mode: ControlMode): void;
  resume(): void;
  restart(): void;
  quit(): void;
  toggleMute(): void;
  pause(): void;
  jump(): void;
  screenChanged(id: ScreenId): void;
}

/** Shown next to your jump count in the HUD. */
const JUMP_KEY: Record<ControlMode, string> = { keyboard: '↑', mouse: 'click', touch: '', gamepad: 'A' };

export class Overlay {
  screen: ScreenId = 'menu';
  private screens = {
    menu: $('menu'),
    how: $('how'),
    install: $('install'),
    pause: $('pause'),
    over: $('over'),
  };
  private hud = $('hud');
  private bannerTimer = 0;
  private hintTimer = 0;
  private lastLives: number = CONFIG.lives;
  private lastMult = 1;
  private lastPowers = '';
  private flashTimer = 0;
  private lastNext: ColorId | null = null;
  private arrowTimers = [0, 0];
  private lastJumps = 0;
  private mode: ControlMode = 'keyboard';

  constructor(private act: OverlayActions) {
    // Title letters in the ball colors.
    const title = $('title');
    const text = title.textContent ?? '';
    title.textContent = '';
    let ci = 0;
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch === ' ' ? '\u00a0' : ch;
      if (ch !== ' ') {
        s.style.color = COLORS[ci++ % COLORS.length].css;
        s.style.animationDelay = `${i * 0.08}s`;
      }
      title.appendChild(s);
    });

    for (const btn of document.querySelectorAll<HTMLButtonElement>('.mode')) {
      btn.addEventListener('click', () => act.selectMode(btn.dataset.mode as ControlMode));
    }
    $('playBtn').addEventListener('click', () => act.play());
    $('againBtn').addEventListener('click', () => act.play());
    $('menuBtn').addEventListener('click', () => act.quit());
    $('resumeBtn').addEventListener('click', () => act.resume());
    $('restartBtn').addEventListener('click', () => act.restart());
    $('quitBtn').addEventListener('click', () => act.quit());
    $('pauseBtn').addEventListener('click', () => act.pause());
    $('muteBtn').addEventListener('click', () => act.toggleMute());
    // Touch Jump button: react on touch-down so it feels instant.
    $('touchJump').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      act.jump();
    });
    $('howBtn').addEventListener('click', () => this.show('how'));
    $('installBtn').addEventListener('click', () => this.show('install'));
    for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => this.show('menu'));
  }

  show(id: ScreenId): void {
    this.screen = id;
    for (const [k, el] of Object.entries(this.screens)) el.classList.toggle('hidden', k !== id);
    this.act.screenChanged(id);
  }

  showHud(on: boolean): void {
    this.hud.classList.toggle('hidden', !on);
  }

  setMode(mode: ControlMode, recommended: ControlMode | null): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('.mode')) {
      btn.classList.toggle('selected', btn.dataset.mode === mode);
      btn.querySelector('.rec')?.remove();
      if (recommended && btn.dataset.mode === recommended && btn.closest('#modes')) {
        const tag = document.createElement('span');
        tag.className = 'rec';
        tag.textContent = 'Suggested';
        btn.appendChild(tag);
      }
    }
    this.mode = mode;
    this.lastPowers = '-';
    document.body.classList.toggle('steer-mouse', mode === 'mouse');
    document.body.classList.toggle('steer-touch', mode === 'touch');
  }

  setPadStatus(text: string): void {
    $('padStatus').textContent = text;
  }

  setBest(best: number, rows: number): void {
    $('menuBest').textContent = best > 0 ? `Best: ${best.toLocaleString()} · ${rows} rows` : '';
  }

  setMuted(m: boolean): void {
    $('muteBtn').textContent = m ? 'Sound: off' : 'Sound: on';
  }

  /** Updates the HUD from the run state. Cheap enough to call every frame. */
  updateHud(s: RunState, rainbow: boolean, nextColor: ColorId | null = null): void {
    $('score').textContent = s.score.toLocaleString();
    const m = multiplier(s.combo);
    const mult = $('mult');
    if (m !== this.lastMult) {
      mult.className = `mult x${m}`;
      mult.textContent = `x${m}`;
      if (m > this.lastMult) {
        mult.classList.add('bump');
        setTimeout(() => mult.classList.remove('bump'), 160);
      }
      this.lastMult = m;
    }
    $('comboCount').textContent = s.combo >= 3 ? `${s.combo} in a row` : '';

    if (s.lives !== this.lastLives || !$('lives').childElementCount) {
      const lives = $('lives');
      lives.innerHTML = '';
      for (let i = 0; i < CONFIG.maxLives; i++) {
        const h = document.createElement('span');
        h.className = 'heart' + (i < s.lives ? '' : ' empty') + (i === s.lives && s.lives < this.lastLives ? ' lost' : '');
        h.textContent = '♥';
        lives.appendChild(h);
      }
      this.lastLives = s.lives;
    }

    const you = $('you');
    const jackpot = s.jackpotColor;
    you.classList.toggle('rainbow', rainbow);
    you.classList.toggle('jackpot', jackpot !== null);
    $('youDot').style.background = COLORS[jackpot ?? s.color].css;
    $('youName').textContent = rainbow ? 'Any color!' : jackpot !== null ? `${COLORS[jackpot].name} · ${CONFIG.jackpot.pointsMultiplier}×` : COLORS[s.color].name;
    // Heads-up when a color pad is coming: "Red → Green".
    const next = $('youNext');
    if (nextColor !== null && nextColor !== this.lastNext) {
      $('youNextDot').style.background = COLORS[nextColor].css;
      $('youNextName').textContent = COLORS[nextColor].name;
    }
    // While a Jackpot is waiting, the chip shows just that, to keep it simple.
    const showNext = nextColor !== null && jackpot === null;
    next.classList.toggle('hidden', !showNext);
    you.classList.toggle('upcoming', showNext);
    this.lastNext = nextColor;

    const powers: string[] = [];
    if (s.shield) powers.push('🛡️ Shield');
    if (s.rainbowRows > 0) powers.push(`🌈 ${s.rainbowRows}`);
    if (s.slowmoTime > 0) powers.push(`⏳ ${Math.ceil(s.slowmoTime)}s`);
    if (s.turboTime > 0) powers.push(`⚡ ${Math.ceil(s.turboTime)}s`);
    if (s.magnetRows > 0) powers.push(`🧲 ${s.magnetRows}`);
    if (s.jumps > 0) powers.push(`🦘 ×${s.jumps}${JUMP_KEY[this.mode] ? ` <small>${JUMP_KEY[this.mode]}</small>` : ''}`);
    const key = powers.join('|');
    if (key !== this.lastPowers) {
      $('powers').innerHTML = powers.map((p) => `<span class="power">${p}</span>`).join('');
      this.lastPowers = key;
    }

    // Touch mode: a Jump button appears while you have jumps.
    if (s.jumps !== this.lastJumps) {
      const jb = $('touchJump');
      jb.classList.toggle('on', s.jumps > 0);
      $('touchJumpCount').textContent = `×${s.jumps}`;
      if (s.jumps > this.lastJumps) {
        jb.classList.remove('intro');
        void jb.offsetWidth;
        jb.classList.add('intro');
      }
      this.lastJumps = s.jumps;
    }
  }

  resetHud(): void {
    this.lastLives = -1;
    this.lastMult = 0;
    this.lastPowers = '-';
    this.lastJumps = -1;
  }

  /** Lights up the left or right touch button. */
  pressArrow(dir: -1 | 1): void {
    const btn = $(dir < 0 ? 'touchLeft' : 'touchRight');
    btn.classList.remove('intro', 'pressed');
    void btn.offsetWidth;
    btn.classList.add('pressed');
    clearTimeout(this.arrowTimers[dir < 0 ? 0 : 1]);
    this.arrowTimers[dir < 0 ? 0 : 1] = window.setTimeout(() => btn.classList.remove('pressed'), 140);
  }

  /** Pulses both touch buttons at the start of a run so players see where to tap. */
  introArrows(): void {
    for (const id of ['touchLeft', 'touchRight']) {
      const btn = $(id);
      btn.classList.remove('intro');
      void btn.offsetWidth;
      btn.classList.add('intro');
    }
  }

  bumpColor(): void {
    const you = $('you');
    you.classList.remove('bump');
    void you.offsetWidth;
    you.classList.add('bump');
  }

  banner(text: string, color = '#fff', ms = 1300): void {
    const b = $('banner');
    b.textContent = text;
    b.style.color = color;
    b.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => b.classList.remove('on'), ms);
  }

  hint(text: string, ms = 3200): void {
    const h = $('hint');
    h.textContent = text;
    h.classList.add('on');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => h.classList.remove('on'), ms);
  }

  hideHint(): void {
    $('hint').classList.remove('on');
  }

  flash(css: string, strength = 0.38): void {
    const f = $('flash');
    f.style.background = css;
    f.style.setProperty('--flash', String(strength));
    f.classList.add('on');
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => f.classList.remove('on'), 60);
  }

  countdown(text: string): void {
    const c = $('countdown');
    c.textContent = text;
    c.classList.remove('pop');
    if (text) {
      void c.offsetWidth;
      c.classList.add('pop');
    }
  }

  showGameOver(s: RunState, isBest: boolean): void {
    $('overScore').textContent = s.score.toLocaleString();
    $('newBest').classList.toggle('hidden', !isBest);
    $('overStats').innerHTML = [
      [s.rowsPassed, 'rows'],
      [s.bestCombo, 'best combo'],
      [Math.floor(s.rowsPassed / CONFIG.rowsPerLevel) + 1, 'level'],
    ]
      .map(([v, l]) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`)
      .join('');
    this.show('over');
  }

  colorCss(id: ColorId): string {
    return COLORS[id].css;
  }
}

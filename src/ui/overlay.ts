// The HTML layer over the 3D scene: menus, HUD, banners and flashes.

import { COLORS, CONFIG, DIFFICULTIES, type ColorId, type Difficulty } from '../config';
import type { ControlMode } from '../input/types';
import type { RunState } from '../game/rules';
import { hardBoost, multiplier, speedForRows } from '../game/rules';
import { BOARD_SIZE, checkInitials, type Entry } from '../leaderboard';

export type ScreenId = 'menu' | 'difficulty' | 'how' | 'install' | 'pause' | 'over' | 'board' | null;

export const DIFF_LABEL: Record<Difficulty, string> = { easy: '🙂 Easy', hard: '🔥 Hard' };

const DIFF_HELP: Record<ControlMode, string> = {
  keyboard: '← → to choose, Enter to start',
  mouse: 'Click one to start',
  touch: 'Tap one to start',
  gamepad: 'D-pad to choose, A to start',
};

const ENTRY_HELP: Record<ControlMode, string> = {
  keyboard: 'Type your initials, then press Enter',
  mouse: 'Type your initials or use ▲ ▼, then Save',
  touch: 'Tap a letter to type, or use ▲ ▼',
  gamepad: 'D-pad to pick letters, A to save',
};

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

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
  submitInitials(initials: string): void;
  /** Opens the leaderboard (on a given difficulty's board, or the one that fits best). */
  openBoard(difficulty?: Difficulty): void;
  /** Picked Easy or Hard in the popup after Play. */
  chooseDifficulty(difficulty: Difficulty): void;
}

export interface BoardView {
  /** Which board is showing. */
  difficulty: Difficulty;
  /** Opened from the game-over screen (shows "Play again"). */
  afterRun: boolean;
  /** Your entry to highlight, if you just saved one. */
  highlightId?: number;
  /** Your rank and score, to show above the list. */
  rank?: number;
  score?: number;
  loading?: boolean;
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
    board: $('board'),
    difficulty: $('difficulty'),
  };
  /** The highlighted card in the Easy / Hard popup. */
  difficulty: Difficulty = 'easy';
  /** The initials picker on the game-over screen. */
  private entry = { active: false, busy: false, letters: ['A', 'A', 'A'], cursor: 0 };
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
    $('againBtn').addEventListener('click', () => act.restart());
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

    // Leaderboard
    $('menuBoardBtn').addEventListener('click', () => act.openBoard());
    $('menuRecord').addEventListener('click', () => act.openBoard());
    $('overBoardBtn').addEventListener('click', () => act.openBoard());
    $('boardPlay').addEventListener('click', () => act.restart());
    for (const tab of document.querySelectorAll<HTMLButtonElement>('#boardTabs .tab')) {
      tab.addEventListener('click', () => act.openBoard(tab.dataset.diff as Difficulty));
    }

    // Easy / Hard popup
    for (const card of document.querySelectorAll<HTMLButtonElement>('.diff')) {
      const d = card.dataset.diff as Difficulty;
      card.addEventListener('click', () => act.chooseDifficulty(d));
      card.addEventListener('focus', () => this.selectDifficulty(d));
    }
    $('diffBack').addEventListener('click', () => this.show('menu'));
    $('boardBack').addEventListener('click', () => (this.boardAfterRun ? act.quit() : this.show('menu')));
    $('entrySave').addEventListener('click', () => this.entrySubmit());
    $('entrySkip').addEventListener('click', () => this.entrySkip());
    for (const slot of document.querySelectorAll<HTMLElement>('.slot')) {
      const i = Number(slot.dataset.i);
      slot.querySelector('.letter')!.addEventListener('click', () => {
        // Tapping a letter selects it and brings up the on-screen keyboard on phones.
        this.entry.cursor = i;
        this.renderEntry();
        $<HTMLInputElement>('entryInput').focus({ preventScroll: true });
      });
      for (const n of slot.querySelectorAll<HTMLButtonElement>('.nudge')) {
        n.addEventListener('click', () => {
          this.entry.cursor = i;
          this.entryChange(Number(n.dataset.d));
        });
      }
    }
    const input = $<HTMLInputElement>('entryInput');
    input.addEventListener('beforeinput', (e) => {
      e.preventDefault();
      if (e.inputType.startsWith('delete')) this.entryBackspace();
      else for (const ch of e.data ?? '') this.entryType(ch);
    });
    input.addEventListener('input', () => {
      // Fallback for browsers that ignore preventDefault on beforeinput.
      for (const ch of input.value) this.entryType(ch);
      input.value = '';
    });
    // While picking initials, the picker gets the keyboard (so A, D, W, S, P don't steer or pause).
    window.addEventListener('keydown', (e) => this.onEntryKey(e), true);
  }

  private boardAfterRun = false;

  /** Shows the Easy / Hard popup with `selected` highlighted. */
  showDifficulty(selected: Difficulty, best: Record<Difficulty, number>): void {
    $('diffHelp').textContent = DIFF_HELP[this.mode];
    $('diffBestEasy').textContent = best.easy > 0 ? `Your best: ${best.easy.toLocaleString()}` : '';
    $('diffBestHard').textContent = best.hard > 0 ? `Your best: ${best.hard.toLocaleString()}` : '';
    this.selectDifficulty(selected);
    this.show('difficulty');
  }

  selectDifficulty(d: Difficulty): void {
    this.difficulty = d;
    for (const card of document.querySelectorAll<HTMLElement>('.diff')) card.classList.toggle('selected', card.dataset.diff === d);
  }

  /** Arrow keys / D-pad in the popup: flip between the two. */
  moveDifficulty(): void {
    this.selectDifficulty(DIFFICULTIES[(DIFFICULTIES.indexOf(this.difficulty) + 1) % DIFFICULTIES.length]);
  }

  get entryActive(): boolean {
    return this.entry.active && this.screen === 'over';
  }

  private onEntryKey(e: KeyboardEvent): void {
    if (!this.entryActive || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    const fromInput = e.target === $('entryInput');
    if (/^[a-z]$/i.test(k)) {
      e.stopPropagation();
      if (fromInput) return; // the input's beforeinput handles it
      e.preventDefault();
      this.entryType(k);
      return;
    }
    const keys: Record<string, () => void> = {
      ArrowLeft: () => this.entryMove(-1),
      ArrowRight: () => this.entryMove(1),
      ArrowUp: () => this.entryChange(1),
      ArrowDown: () => this.entryChange(-1),
      Backspace: () => this.entryBackspace(),
      Enter: () => this.entrySubmit(),
      Escape: () => this.entrySkip(),
      ' ': () => {},
    };
    const fn = keys[k];
    if (!fn) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat || k.startsWith('Arrow') || k === 'Backspace') fn();
  }

  entryMove(dir: number): void {
    if (this.entry.busy) return;
    this.entry.cursor = Math.max(0, Math.min(2, this.entry.cursor + dir));
    this.renderEntry();
  }

  /** Steps the selected letter through the alphabet (wraps around). */
  entryChange(dir: number): void {
    if (this.entry.busy) return;
    const e = this.entry;
    const i = LETTERS.indexOf(e.letters[e.cursor]);
    e.letters[e.cursor] = LETTERS[(i + dir + 26) % 26];
    this.renderEntry();
  }

  entryType(ch: string): void {
    if (this.entry.busy || !/^[a-z]$/i.test(ch)) return;
    const e = this.entry;
    e.letters[e.cursor] = ch.toUpperCase();
    e.cursor = Math.min(2, e.cursor + 1);
    this.renderEntry();
  }

  entryBackspace(): void {
    if (this.entry.busy) return;
    this.entry.cursor = Math.max(0, this.entry.cursor - 1);
    this.renderEntry();
  }

  entrySubmit(): void {
    if (this.entry.busy) return;
    const initials = this.entry.letters.join('');
    const bad = checkInitials(initials);
    if (bad) {
      this.entryError(bad);
      return;
    }
    $<HTMLInputElement>('entryInput').blur();
    this.entryBusy(true);
    this.act.submitInitials(initials);
  }

  entrySkip(): void {
    if (this.entry.busy) return;
    this.entry.active = false;
    $<HTMLInputElement>('entryInput').blur();
    $('entry').classList.add('hidden');
    $('overActions').classList.remove('hidden');
    $('againBtn').focus({ preventScroll: true });
  }

  entryBusy(busy: boolean): void {
    this.entry.busy = busy;
    $('entry').classList.toggle('busy', busy);
    $<HTMLButtonElement>('entrySave').textContent = busy ? 'Saving…' : 'Save my score';
    if (busy) $('entryMsg').textContent = '';
  }

  entryError(msg: string): void {
    this.entryBusy(false);
    $('entryMsg').textContent = msg;
  }

  private renderEntry(): void {
    const e = this.entry;
    document.querySelectorAll<HTMLElement>('.slot').forEach((slot, i) => {
      slot.querySelector('.letter')!.textContent = e.letters[i];
      slot.classList.toggle('on', i === e.cursor);
    });
    $('entryMsg').textContent = '';
  }

  /** The best score on each global board, shown on the start screen. */
  setRecord(easy: Entry | null, hard: Entry | null, enabled: boolean): void {
    document.body.classList.toggle('no-board', !enabled);
    const r = $('menuRecord');
    const parts = [easy && `Easy ${easy.initials} ${easy.score.toLocaleString()}`, hard && `Hard ${hard.initials} ${hard.score.toLocaleString()}`].filter(Boolean);
    r.classList.toggle('hidden', parts.length === 0);
    r.textContent = parts.length === 2 ? `🏆 Records · ${parts.join(' · ')}` : `🏆 Record · ${parts[0] ?? ''}`;
  }

  /** The board the leaderboard screen is showing. */
  boardDifficulty: Difficulty = 'easy';

  showBoard(top: Entry[] | null, view: BoardView): void {
    this.boardAfterRun = view.afterRun;
    this.boardDifficulty = view.difficulty;
    for (const tab of document.querySelectorAll<HTMLElement>('#boardTabs .tab')) {
      const on = tab.dataset.diff === view.difficulty;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
    }
    const list = $('boardList');
    list.innerHTML = '';
    for (const [i, e] of (top ?? []).entries()) {
      const li = document.createElement('li');
      li.className = 'board-row' + (e.id === view.highlightId ? ' you' : '') + (i < 3 ? ` medal m${i + 1}` : '');
      li.innerHTML = `<span class="rank">${i + 1}</span><span class="who"></span><span class="pts">${e.score.toLocaleString()}</span><span class="rows">${e.rows} rows</span>`;
      li.querySelector('.who')!.textContent = e.initials;
      list.appendChild(li);
    }
    const msg = $('boardMsg');
    msg.textContent =
      view.loading && !top?.length
        ? 'Loading…'
        : top === null
          ? "Couldn't load the leaderboard. Check your connection."
          : top.length === 0
            ? `No ${view.difficulty === 'hard' ? 'Hard' : 'Easy'} scores yet. Be the first!`
            : '';
    const you = $('boardYou');
    let line = '';
    if (view.highlightId !== undefined && view.rank) line = view.rank <= BOARD_SIZE ? `You're #${view.rank} in the world!` : `You're #${view.rank}. So close!`;
    else if (view.afterRun && view.score && view.rank) line = `Your ${view.score.toLocaleString()} would be #${view.rank}`;
    you.textContent = line;
    you.classList.toggle('hidden', !line);
    $('boardPlay').classList.toggle('hidden', !view.afterRun);
    $('boardBack').textContent = view.afterRun ? 'Menu' : 'Back';
    if (this.screen !== 'board') this.show('board');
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
    $('entryHelp').textContent = ENTRY_HELP[mode];
    document.body.classList.toggle('steer-mouse', mode === 'mouse');
    document.body.classList.toggle('steer-touch', mode === 'touch');
  }

  setPadStatus(text: string): void {
    $('padStatus').textContent = text;
  }

  /** Your best scores on this device, shown on the start screen. */
  setBest(easy: number, hard: number): void {
    const parts = [easy > 0 && `Easy ${easy.toLocaleString()}`, hard > 0 && `Hard ${hard.toLocaleString()}`].filter(Boolean);
    $('menuBest').textContent = parts.length ? `Your best: ${parts.join(' · ')}` : '';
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

    // Hard mode: how much faster than normal you're going.
    const boost = $('boost');
    const hard = s.difficulty === 'hard';
    boost.classList.toggle('hidden', !hard);
    document.body.classList.toggle('hard-run', hard);
    if (hard) {
      const pct = Math.round((hardBoost(s) / speedForRows(s.rowsPassed)) * 100);
      const text = pct > 0 ? `🔥 Hard · +${pct}% speed` : '🔥 Hard';
      if (boost.textContent !== text) boost.textContent = text;
      boost.classList.toggle('hot', pct >= 50);
    }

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

  /**
   * `rank` is set when the score makes the global top list (asks for initials).
   * `boardUp` is false when the leaderboard couldn't be reached.
   */
  showGameOver(s: RunState, isBest: boolean, rank: number | null = null, initials = '', boardUp = true): void {
    this.entry = { active: rank !== null, busy: false, letters: (/^[A-Z]{3}$/.test(initials) ? initials : 'AAA').split(''), cursor: 0 };
    this.entryBusy(false);
    $('entry').classList.toggle('hidden', rank === null);
    $('overActions').classList.toggle('hidden', rank !== null);
    if (rank !== null) {
      $('entryRank').textContent = `#${rank}`;
      $('entryBoard').textContent = s.difficulty === 'hard' ? 'Hard' : 'Easy';
      this.renderEntry();
    }
    $('overDiff').textContent = DIFF_LABEL[s.difficulty];
    $('overDiff').className = `diff-tag ${s.difficulty}`;
    $('overNote').textContent = boardUp ? '' : 'Leaderboard offline: scores are saved on this device only.';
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

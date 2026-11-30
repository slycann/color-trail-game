// The game: runs the main loop, spawns rows along the road, and ties rules, 3D and input together.

import * as THREE from 'three';
import { COLORS, CONFIG, laneOffset, type ColorId, type Difficulty, type PowerKind } from '../config';
import { sfx } from '../audio/sfx';
import { rumble } from '../input/gamepad';
import { InputHub } from '../input/index';
import { board } from '../leaderboard';
import type { ControlMode, Intent } from '../input/types';
import { save } from '../save';
import { telemetry } from '../telemetry';
import { MODES, MODE_HINTS, Overlay, type ScreenId } from '../ui/overlay';
import { BallPool, PICKUP_COLORS, PlayerBall, Particles, animateColorPads, animatePickup, makeColorPad, makePickup } from '../world/actors';
import { World } from '../world/scene';
import { RoadMeshes, TrackPath, newFrame, orientToFrame } from '../world/track';
import { NO_BALL, RowPlanner, colorCountForRow, type RowPlan } from './rows';
import { currentSpeed, hardBoost, levelOf, newRun, passColorPad, resolveRow, skipRow, takePickupRow, tickRun, useJump, type RunState } from './rules';

type Phase = 'menu' | 'countdown' | 'playing' | 'paused' | 'dying' | 'over';

interface LiveBall {
  mesh: THREE.Mesh;
  color: ColorId;
  /** Lane it's in now (a Magnet can move it). */
  lane: number;
  /** Where it sits now; slides toward its lane's spot. */
  base: THREE.Vector3;
  up: THREE.Vector3;
  phase: number;
  state: 'idle' | 'absorb' | 'gone';
  t: number;
}

interface LiveRow {
  plan: RowPlan;
  d: number;
  /** One per lane; null where a power-up sits instead of a ball. */
  balls: (LiveBall | null)[];
  /** Ball center for each lane. */
  laneSpots: THREE.Vector3[];
  resolved: boolean;
  pad?: { obj: THREE.Group; d: number; passed: boolean; color: ColorId; t: number };
  pickup?: { obj: THREE.Group; lane: number; kind: PowerKind; color?: ColorId; taken: boolean; t: number };
}

const PICKUP_LABEL: Record<PowerKind, string> = {
  rainbow: '🌈 Rainbow!',
  shield: '🛡️ Shield!',
  slowmo: '⏳ Slow-mo!',
  heart: '❤️ +1 Heart',
  jump: `🦘 +${CONFIG.jump.charges} Jumps!`,
  jackpot: '🎰 Jackpot!',
  turbo: '⚡ Turbo! Double points',
  magnet: '🧲 Magnet!',
};

const JUMP_HINTS: Record<ControlMode, string> = {
  keyboard: 'Press ↑ or Space to jump over a row',
  mouse: 'Click to jump over a row',
  touch: 'Tap Jump to hop over a row',
  gamepad: 'Press A to jump over a row',
};

/** Rows this far ahead (or closer) get pulled by a Magnet. */
const MAGNET_RANGE = 48;

/** What a run did, for the anonymous play stats. */
interface RunStats {
  frames: number;
  frameTime: number;
  topSpeed: number;
  pickups: Partial<Record<PowerKind, number>>;
  jackpotHits: number;
  jumps: number;
}
const newRunStats = (): RunStats => ({ frames: 0, frameTime: 0, topSpeed: 0, pickups: {}, jackpotHits: 0, jumps: 0 });

export class Game {
  private phase: Phase = 'menu';
  private pausedFrom: Phase = 'playing';
  private path = new TrackPath(Math.floor(Math.random() * 1e9));
  private world: World;
  private road: RoadMeshes;
  private player = new PlayerBall();
  private pool = new BallPool();
  private particles = new Particles();
  private things = new THREE.Group();
  private ui: Overlay;
  private input: InputHub;

  private run: RunState = newRun(0);
  private planner = new RowPlanner(1);
  private rows: LiveRow[] = [];
  private nextRowD = 0;

  private playerD = 0;
  private speed: number = CONFIG.speed.menuMetersPerSec;
  private rolled = 0;
  private lane = 1;
  private lateral = 0;
  private lean = 0;
  private countdownT = 0;
  private countdownShown = '';
  private dyingT = 0;
  /** The current jump, measured in meters along the road. */
  private jumpArc: { from: number; to: number; h: number } | null = null;
  private lift = 0;
  /** Seconds of actual play this run (sent with a leaderboard score as a sanity check). */
  private playSeconds = 0;
  private runStats = newRunStats();
  /** A run has started and its stats haven't been sent yet. */
  private runOpen = false;
  private time = 0;
  private last = performance.now();
  private level = 1;
  private colorCount = 3;
  private mode: ControlMode;
  /** Easy or Hard: picked in the popup after Play, kept for "Play again". */
  private difficulty: Difficulty = save.difficulty;
  /** The score you just saved, to highlight on the board. */
  private saved: { difficulty: Difficulty; id: number; rank: number } | null = null;
  private menuIndex = 0;
  private f = newFrame();
  private v = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.world = new World(canvas, this.path);
    this.road = new RoadMeshes(this.path);
    this.world.scene.add(this.road.group, this.player.group, this.pool.group, this.particles.mesh, this.things);

    this.ui = new Overlay({
      play: () => this.askDifficulty(),
      selectMode: (m) => this.setMode(m, true),
      resume: () => this.resume(),
      restart: () => this.startRun(),
      quit: () => this.toMenu(),
      toggleMute: () => this.toggleMute(),
      pause: () => this.pause(),
      jump: () => this.tryJump(),
      submitInitials: (initials) => void this.submitInitials(initials),
      openBoard: (d) => this.openBoard(d),
      chooseDifficulty: (d) => this.startRun(d),
      screenChanged: (id) => this.onScreen(id),
    });
    this.input = new InputHub((i) => this.onIntent(i), canvas);
    this.input.onGamepadChange = (on) => this.onGamepad(on);

    sfx.setMuted(save.muted);
    this.ui.setMuted(save.muted);
    this.ui.setBest(save.best, save.bestHard);
    this.mode = save.mode ?? this.recommendedMode();
    this.setMode(this.mode, false);
    this.updatePadStatus();
    board.onChange = () => this.ui.setRecord(board.top('easy')?.[0] ?? null, board.top('hard')?.[0] ?? null, board.enabled);
    board.onChange();
    void board.refreshAll();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('blur', () => this.pause());
    // Closing the page mid-run still counts the run (sent as a beacon).
    window.addEventListener('pagehide', () => this.reportRun('left', false, true));

    this.world.updateCamera(this.playerD, 0, 0, true);
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------------------------------
  // Controls and screens

  private recommendedMode(): ControlMode {
    if (this.input?.gamepadConnected()) return 'gamepad';
    if (window.matchMedia('(pointer: coarse)').matches) return 'touch';
    return 'keyboard';
  }

  private setMode(mode: ControlMode, chosen: boolean): void {
    this.mode = mode;
    this.input.mode = mode;
    this.menuIndex = MODES.indexOf(mode);
    if (chosen) {
      save.mode = mode;
      save.write();
      sfx.unlock();
      sfx.move();
    }
    this.ui.setMode(mode, this.recommendedMode());
    this.input.resetSteering();
  }

  private onGamepad(connected: boolean): void {
    this.updatePadStatus();
    this.ui.setMode(this.mode, this.recommendedMode());
    if (connected && this.phase === 'menu' && !save.mode) this.setMode('gamepad', false);
    if (!connected && this.mode === 'gamepad') this.pause();
  }

  private updatePadStatus(): void {
    const on = this.input.gamepadConnected();
    this.ui.setPadStatus(on ? '🎮 Controller connected: press A to play' : this.mode === 'gamepad' ? 'Connect your controller and press any button' : '');
  }

  private onScreen(id: ScreenId): void {
    this.input.steering = id === null && (this.phase === 'playing' || this.phase === 'countdown');
  }

  private toggleMute(): void {
    save.muted = !save.muted;
    save.write();
    sfx.setMuted(save.muted);
    this.ui.setMuted(save.muted);
  }

  private onIntent(i: Intent): void {
    sfx.unlock();
    const screen = this.ui.screen;
    if (this.phase === 'playing' || this.phase === 'countdown') {
      if (i.kind === 'step') {
        this.setLane(this.lane + i.dir);
        if (this.mode === 'touch') this.ui.pressArrow(i.dir);
      }
      else if (i.kind === 'lane') this.setLane(i.lane);
      else if (i.kind === 'jump' || i.kind === 'confirm') this.tryJump();
      else if (i.kind === 'pause' || i.kind === 'back') this.pause();
      return;
    }
    if (this.phase === 'paused') {
      if (i.kind === 'pause' || i.kind === 'confirm') this.resume();
      else if (i.kind === 'back') this.toMenu();
      else if (i.kind === 'step') this.setMode(MODES[(MODES.indexOf(this.mode) + i.dir + MODES.length) % MODES.length], true);
      return;
    }
    if (this.phase === 'over' && screen === 'over' && this.ui.entryActive) {
      // Picking initials with a controller: D-pad left/right picks the letter, up/down changes it.
      if (i.kind === 'step') this.ui.entryMove(i.dir);
      else if (i.kind === 'jump') this.ui.entryChange(1);
      else if (i.kind === 'down') this.ui.entryChange(-1);
      else if (i.kind === 'confirm') this.ui.entrySubmit();
      else if (i.kind === 'back') this.ui.entrySkip();
      return;
    }
    // Leaderboard: left/right switches between the Easy and Hard boards.
    if (screen === 'board' && i.kind === 'step') {
      this.openBoard(this.ui.boardDifficulty === 'easy' ? 'hard' : 'easy');
      return;
    }
    if (this.phase === 'over' && (screen === 'over' || screen === 'board')) {
      if (i.kind === 'confirm') this.startRun();
      else if (i.kind === 'back' || i.kind === 'pause') this.toMenu();
      return;
    }
    if (this.phase === 'menu') {
      if (screen === 'difficulty') {
        if (i.kind === 'step' || i.kind === 'jump' || i.kind === 'down') {
          this.ui.moveDifficulty();
          sfx.move();
        } else if (i.kind === 'confirm') this.startRun(this.ui.difficulty);
        else if (i.kind === 'back' || i.kind === 'pause') this.ui.show('menu');
        return;
      }
      if (screen === 'how' || screen === 'install' || screen === 'board') {
        if (i.kind === 'confirm' || i.kind === 'back' || i.kind === 'pause') this.ui.show('menu');
        return;
      }
      if (i.kind === 'step') {
        this.menuIndex = (this.menuIndex + i.dir + MODES.length) % MODES.length;
        this.setMode(MODES[this.menuIndex], true);
        this.updatePadStatus();
      } else if (i.kind === 'confirm') {
        // Space/Enter on a focused button already clicks it; avoid double-starting.
        const focused = document.activeElement;
        if (!(focused instanceof HTMLButtonElement) || focused.id === 'playBtn') this.askDifficulty();
      }
    }
  }

  private setLane(lane: number): void {
    const l = Math.max(0, Math.min(CONFIG.lanes - 1, lane));
    if (l !== this.lane) {
      this.lane = l;
      sfx.move();
    }
  }

  /** Hops over the next row, if you have a jump and the row is close enough. */
  private tryJump(): void {
    if (this.phase !== 'playing' || this.jumpArc || this.run.jumps <= 0) return;
    const next = this.rows.find((r) => !r.resolved && r.d > this.playerD);
    if (!next || next.d - this.playerD > CONFIG.jump.reach) return;
    useJump(this.run);
    this.runStats.jumps++;
    const to = next.d + CONFIG.jump.landPast;
    const len = to - this.playerD;
    this.jumpArc = { from: this.playerD, to, h: THREE.MathUtils.clamp(0.8 + len * 0.14, 1.2, 2.5) };
    sfx.jump();
    this.particles.burst(this.playerPos(0.1), PICKUP_COLORS.jump, 12, { speed: 4, size: 0.08, gravity: 6, life: 0.5 });
  }

  private updateJump(): void {
    const a = this.jumpArc;
    if (!a) return;
    const p = (this.playerD - a.from) / (a.to - a.from);
    if (p >= 1 || this.phase !== 'playing') {
      this.jumpArc = null;
      this.lift = 0;
      if (this.phase === 'playing') {
        sfx.land();
        this.player.pulse();
        this.particles.burst(this.playerPos(0.1), 0xffffff, 14, { speed: 4, size: 0.08, gravity: 8, life: 0.4 });
      }
      return;
    }
    this.lift = 4 * a.h * p * (1 - p);
  }

  private pause(): void {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    this.pausedFrom = this.phase;
    this.phase = 'paused';
    this.ui.countdown('');
    this.ui.show('pause');
    this.input.steering = false;
  }

  private resume(): void {
    if (this.phase !== 'paused') return;
    // A short countdown so you're ready when it starts moving again.
    this.phase = 'countdown';
    this.countdownT = this.pausedFrom === 'countdown' ? Math.max(this.countdownT, 1.5) : 1.5;
    this.countdownShown = '';
    this.last = performance.now();
    this.ui.show(null);
    this.input.resetSteering();
  }

  private toMenu(): void {
    this.reportRun('quit');
    this.phase = 'menu';
    this.clearRows();
    this.ui.showHud(false);
    this.ui.countdown('');
    this.ui.hideHint();
    this.ui.setBest(save.best, save.bestHard);
    this.ui.show('menu');
    void board.refreshAll();
    this.updatePadStatus();
    this.resetPlayerLook();
  }

  private resetPlayerLook(): void {
    this.jumpArc = null;
    this.lift = 0;
    this.player.endRainbow();
    this.player.setShield(false);
  }

  // ------------------------------------------------------------------------------------------
  // Runs

  /** After Play: the popup that asks Easy or Hard (the last one you played is picked first). */
  private askDifficulty(): void {
    sfx.unlock();
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.ui.showDifficulty(this.difficulty, { easy: save.best, hard: save.bestHard });
  }

  /** Starts a run. Without a difficulty, plays the same one again. */
  private startRun(difficulty: Difficulty = this.difficulty): void {
    this.reportRun('restart');
    sfx.unlock();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (difficulty !== save.difficulty) {
      save.difficulty = difficulty;
      save.write();
    }
    this.difficulty = difficulty;
    this.saved = null;
    this.clearRows();
    const startColor = Math.floor(Math.random() * colorCountForRow(0));
    this.planner = new RowPlanner(Math.floor(Math.random() * 1e9), startColor);
    this.run = newRun(startColor, difficulty);
    this.path.difficultyFrom = this.playerD;
    this.nextRowD = this.playerD + CONFIG.firstRowAt;
    this.level = 1;
    this.colorCount = colorCountForRow(0);
    this.resetPlayerLook();
    this.player.setColor(startColor);
    this.phase = 'countdown';
    this.countdownT = 3;
    this.countdownShown = '';
    this.ui.resetHud();
    this.ui.updateHud(this.run, false);
    this.ui.show(null);
    this.ui.showHud(true);
    this.input.resetSteering();
    this.ui.hint(difficulty === 'hard' ? `🔥 Hard: faster after every ball. ${MODE_HINTS[this.mode]}` : MODE_HINTS[this.mode], 4000);
    if (this.mode === 'touch') this.ui.introArrows();
    this.spawnRows();
    this.playSeconds = 0;
    this.runStats = newRunStats();
    this.runOpen = true;
    void board.refresh(difficulty); // so we know the cutoff for the top list when this run ends
  }

  // ------------------------------------------------------------------------------------------
  // Global leaderboard

  /** Shows a board: the one you just played after a run, else the last one you played. */
  private openBoard(d: Difficulty = this.difficulty): void {
    const afterRun = this.phase === 'over';
    const run = this.run;
    const view = () => {
      const saved = this.saved?.difficulty === d ? this.saved : null;
      const mine = afterRun && run.difficulty === d && run.score > 0;
      return {
        difficulty: d,
        afterRun,
        highlightId: saved?.id,
        score: mine ? run.score : undefined,
        rank: saved ? saved.rank : mine ? board.rankFor(d, run.score) : undefined,
      };
    };
    this.ui.showBoard(board.top(d), { ...view(), loading: true });
    void board.refresh(d).then((top) => {
      if (this.ui.screen === 'board' && this.ui.boardDifficulty === d) this.ui.showBoard(top, view());
    });
  }

  private async submitInitials(initials: string): Promise<void> {
    const run = this.run;
    try {
      const res = await board.submit({
        initials,
        difficulty: run.difficulty,
        score: run.score,
        rows: run.rowsPassed,
        bestCombo: run.bestCombo,
        seconds: Math.max(0.1, Math.round(this.playSeconds * 10) / 10),
      });
      save.initials = initials;
      save.write();
      if (this.run !== run || this.phase !== 'over') return;
      sfx.level();
      this.saved = { difficulty: run.difficulty, id: res.id, rank: res.rank };
      this.ui.showBoard(res.top, { difficulty: run.difficulty, afterRun: true, highlightId: res.id, rank: res.rank });
    } catch (err) {
      this.ui.entryError((err as Error).message);
    }
  }

  private clearRows(): void {
    for (const r of this.rows) this.disposeRow(r);
    this.rows = [];
  }

  private disposeRow(r: LiveRow): void {
    for (const b of r.balls) if (b) this.pool.release(b.mesh);
    if (r.pad) {
      this.things.remove(r.pad.obj);
      (r.pad.obj.getObjectByName('pad') as THREE.Mesh).geometry.dispose();
    }
    if (r.pickup) {
      this.things.remove(r.pickup.obj);
      r.pickup.obj.traverse((o) => {
        if (o instanceof THREE.Sprite) o.material.dispose();
      });
    }
  }

  private spawnRows(): void {
    while (this.nextRowD < this.playerD + CONFIG.viewAhead) {
      const plan = this.planner.next();
      // nextRowD is where the row goes after a normal one-row gap; color pads add extra empty road.
      const d = this.nextRowD + (plan.slotsBefore - 1) * CONFIG.rowSpacing;
      this.nextRowD = d + CONFIG.rowSpacing;
      const row: LiveRow = { plan, d, balls: [], laneSpots: [], resolved: false };
      const f = this.path.frameAt(d, this.f);
      for (let l = 0; l < CONFIG.lanes; l++) {
        row.laneSpots.push(f.pos.clone().addScaledVector(f.right, laneOffset(l)).addScaledVector(f.up, CONFIG.ballRadius));
        const color = plan.balls[l];
        if (color === NO_BALL) {
          row.balls.push(null);
          continue;
        }
        const mesh = this.pool.get(color);
        const base = row.laneSpots[l].clone();
        mesh.position.copy(base);
        row.balls.push({ mesh, color, lane: l, base, up: f.up.clone(), phase: Math.random() * 6, state: 'idle', t: 0 });
      }
      if (plan.colorChange) {
        // The pad sits in the middle of the empty stretch, so there's road to settle before and after it.
        const padD = d - (plan.slotsBefore * CONFIG.rowSpacing) / 2;
        const obj = makeColorPad(this.path, padD, plan.colorChange.color);
        this.things.add(obj);
        row.pad = { obj, d: padD, passed: false, color: plan.colorChange.color, t: 0 };
      }
      if (plan.pickup) {
        // The power-up stands in its lane in line with the balls: pick it or the right color.
        const p = makePickup(plan.pickup.kind, plan.pickup.color);
        p.position.copy(f.pos).addScaledVector(f.right, laneOffset(plan.pickup.lane));
        orientToFrame(p, f);
        this.things.add(p);
        row.pickup = { obj: p, lane: plan.pickup.lane, kind: plan.pickup.kind, color: plan.pickup.color, taken: false, t: 0 };
      }
      this.rows.push(row);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Main loop

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const rawDt = Math.max(0, (now - this.last) / 1000);
    const dt = Math.min(0.05, rawDt);
    this.last = now;
    this.time += dt;
    this.input.poll();

    const moving = this.phase !== 'paused';
    if (this.phase === 'menu' || this.phase === 'over') {
      this.speed += (CONFIG.speed.menuMetersPerSec - this.speed) * (1 - Math.exp(-dt * 2));
      this.path.difficultyFrom = this.playerD;
      if (this.phase === 'menu') this.lane = 1;
    } else if (this.phase === 'countdown') {
      this.tickCountdown(dt);
      const target = currentSpeed(this.run) * 0.85;
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * 1.5));
    } else if (this.phase === 'playing') {
      tickRun(this.run, dt);
      this.playSeconds += dt;
      const target = currentSpeed(this.run);
      // Hard mode settles back to normal speed quickly after a wrong ball.
      const rate = this.run.difficulty === 'hard' && target < this.speed ? CONFIG.hard.slowDownRate : 2.5;
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * rate));
      // Frame rate and top speed for the play stats (gaps over half a second are a hidden tab, not slowness).
      if (rawDt < 0.5) {
        this.runStats.frames++;
        this.runStats.frameTime += rawDt;
      }
      this.runStats.topSpeed = Math.max(this.runStats.topSpeed, this.speed);
    } else if (this.phase === 'dying') {
      this.dyingT -= dt;
      this.speed *= Math.exp(-dt * 3);
      if (this.dyingT <= 0) this.endRun();
    }

    if (moving) {
      const step = this.speed * dt;
      this.playerD += step;
      this.rolled += step;
      if (this.phase === 'playing' || this.phase === 'dying' || this.phase === 'countdown') this.processEvents();
      if (this.phase !== 'menu' && this.phase !== 'over') this.spawnRows();
      this.updateJump();
      if (this.phase === 'playing') this.applyMagnet();
      // Turbo: flames behind the ball and a wider view; slow-mo narrows it a little.
      const turbo = this.phase === 'playing' && this.run.turboTime > 0;
      if (turbo) this.particles.burst(this.playerPos(0.35 + this.lift), PICKUP_COLORS.turbo, 2, { speed: 1.5, size: 0.11, gravity: -1.5, life: 0.35 });
      const slow = this.phase === 'playing' && this.run.slowmoTime > 0;
      // Hard mode widens the view a little as you speed up.
      const boost = this.phase === 'playing' ? (hardBoost(this.run) / CONFIG.hard.maxBoost) * 0.5 : 0;
      this.world.setFovKick(turbo ? 1 : slow ? -0.35 : boost, dt);
    }

    // Slide between lanes and lean into the move.
    const target = laneOffset(this.lane);
    const before = this.lateral;
    if (moving) this.lateral += (target - this.lateral) * (1 - Math.exp(-dt * 18));
    const vel = dt > 0 ? (this.lateral - before) / dt : 0;
    this.lean += (THREE.MathUtils.clamp(vel * 0.03, -0.35, 0.35) - this.lean) * (1 - Math.exp(-dt * 12));

    this.player.update(this.path, this.playerD, this.lateral, this.lean, this.rolled, moving ? dt : 0, this.lift);
    this.animateRows(moving ? dt : 0);
    if (moving) this.particles.update(dt);
    this.road.update(this.playerD - 30, this.playerD + CONFIG.viewAhead + 30);
    this.path.trim(this.playerD);
    this.world.updateCamera(this.playerD, this.lateral, dt);
    if (this.phase === 'playing' || this.phase === 'countdown' || this.phase === 'dying') this.ui.updateHud(this.run, this.player.rainbow, this.upcomingColor());
    this.world.render();
  }

  /** The color of the next color pad, once it's close enough to see. */
  private upcomingColor(): ColorId | null {
    for (const row of this.rows) {
      if (row.pad && !row.pad.passed) return row.pad.d - this.playerD <= CONFIG.colorChange.previewMeters ? row.pad.color : null;
    }
    return null;
  }

  private tickCountdown(dt: number): void {
    this.countdownT -= dt;
    const n = Math.ceil(this.countdownT);
    const label = this.countdownT > 0 ? String(n) : 'Go!';
    if (label !== this.countdownShown) {
      this.countdownShown = label;
      this.ui.countdown(label);
      sfx.countdown(label === 'Go!');
    }
    if (this.countdownT <= 0) {
      this.phase = 'playing';
      this.input.steering = this.ui.screen === null;
      setTimeout(() => {
        if (this.countdownShown === 'Go!') this.ui.countdown('');
      }, 500);
    }
  }

  private processEvents(): void {
    const d = this.playerD;
    for (const row of this.rows) {
      if (row.d - row.plan.slotsBefore * CONFIG.rowSpacing > d) break;
      if (row.pad && !row.pad.passed && d >= row.pad.d) this.onColorPad(row);
      if (!row.resolved && d >= row.d) this.onRow(row);
    }
    // Recycle rows well behind the camera.
    while (this.rows.length && this.rows[0].d < d - CONFIG.camera.back - 6) {
      this.disposeRow(this.rows.shift()!);
    }
  }

  private playerPos(height: number = CONFIG.playerRadius): THREE.Vector3 {
    return this.path.pointAt(this.playerD, this.lateral, height, this.v);
  }

  private onColorPad(row: LiveRow): void {
    const pad = row.pad!;
    pad.passed = true;
    pad.obj.getObjectByName('film')!.visible = false;
    if (this.phase === 'dying') return;
    passColorPad(this.run, pad.color);
    this.player.paint(pad.color);
    const c = COLORS[pad.color];
    this.ui.flash(c.css, 0.18);
    this.ui.bumpColor();
    sfx.gate();
    this.particles.burst(this.playerPos(0.3), c.hex, 40, { speed: 8, size: 0.12, gravity: 7 });
    this.ui.banner(`Now ${c.name}!`, c.css, 1300);
  }

  private onRow(row: LiveRow): void {
    row.resolved = true;
    if (this.phase === 'dying') return;
    const hadJackpot = this.run.jackpotColor !== null;
    if (this.jumpArc && row.d >= this.jumpArc.from && row.d <= this.jumpArc.to) skipRow(this.run);
    else if (row.pickup && this.lane === row.pickup.lane) this.takePickup(row);
    else if (!this.hitBall(row.balls[this.lane]!)) return;
    // A Jackpot lasts one ball: then you're back to your own color.
    if (hadJackpot && this.run.jackpotColor === null) this.player.paint(this.run.color);
    if (this.player.rainbow && this.run.rainbowRows === 0) this.player.endRainbow();

    const lvl = levelOf(this.run);
    if (lvl > this.level) {
      this.level = lvl;
      sfx.level();
      this.ui.banner(`Level ${lvl}`, '#ffe58a', 1500);
    }
    const cc = colorCountForRow(this.run.rowsPassed);
    if (cc > this.colorCount) {
      this.colorCount = cc;
      this.ui.banner(`New color: ${COLORS[cc - 1].name}!`, COLORS[cc - 1].css, 1500);
    }
  }

  /** Rolled over the power-up instead of a ball: safe, keeps the combo, no points for the row. */
  private takePickup(row: LiveRow): void {
    const p = row.pickup!;
    p.taken = true;
    const bonus = takePickupRow(this.run, p.kind, p.color);
    this.runStats.pickups[p.kind] = (this.runStats.pickups[p.kind] ?? 0) + 1;
    sfx.pickup();
    this.player.pulse();
    let label = PICKUP_LABEL[p.kind];
    let css = '#fff';
    let ms = 1000;
    switch (p.kind) {
      case 'rainbow':
        this.player.rainbow = true;
        break;
      case 'shield':
        this.player.setShield(true);
        break;
      case 'heart':
        if (bonus) label = `❤️ +${bonus} points`;
        break;
      case 'jump':
        this.ui.hint(JUMP_HINTS[this.mode], 2600);
        break;
      case 'jackpot': {
        // Your color switches for the next ball only.
        const c = COLORS[p.color!];
        this.player.paint(p.color!);
        this.ui.bumpColor();
        label = `🎰 Hit ${c.name} for ${CONFIG.jackpot.pointsMultiplier}×!`;
        css = c.css;
        ms = 1300;
        break;
      }
      case 'turbo':
        sfx.turbo();
        break;
      case 'magnet':
        sfx.magnet();
        break;
    }
    this.ui.banner(label, css, ms);
    this.particles.burst(this.playerPos(1), PICKUP_COLORS[p.kind], 34, { speed: 6, size: 0.1, gravity: 3 });
  }

  /**
   * Magnet: in the next few rows, the ball you need rolls into your lane (it swaps places with
   * the ball there). A power-up in your lane is left alone, so you can still choose it.
   */
  private applyMagnet(): void {
    let left = this.run.magnetRows;
    let first = true;
    for (const row of this.rows) {
      if (left <= 0) break;
      if (row.resolved) continue;
      left--;
      const isFirst = first;
      first = false;
      const ahead = row.d - this.playerD;
      if (ahead > MAGNET_RANGE) break;
      if (ahead < 1) continue;
      const want = this.lane;
      if (row.pickup && !row.pickup.taken && row.pickup.lane === want) continue;
      const target = isFirst && this.run.jackpotColor !== null ? this.run.jackpotColor : row.plan.targetColor;
      const from = row.balls.findIndex((b) => b && b.state === 'idle' && b.color === target);
      if (from < 0 || from === want || !row.balls[want]) continue;
      const a = row.balls[from]!;
      const b = row.balls[want]!;
      row.balls[from] = b;
      row.balls[want] = a;
      a.lane = want;
      b.lane = from;
    }
  }

  /** Rolled over a ball. Returns false if that ended the run. */
  private hitBall(ball: LiveBall): boolean {
    const boostBefore = hardBoost(this.run);
    const { result, points } = resolveRow(this.run, ball.color);
    const at = ball.mesh.position;
    const hex = COLORS[ball.color].hex;
    if (result === 'jackpot') {
      this.runStats.jackpotHits++;
      ball.state = 'absorb';
      ball.t = 0;
      sfx.jackpot();
      rumble(0.4, 0.6, 140);
      this.player.pulse();
      this.ui.flash('#ffd25a', 0.3);
      this.particles.burst(at, 0xffd25a, 50, { speed: 9, size: 0.13, gravity: 5, life: 1 });
      this.particles.burst(at, hex, 24, { speed: 6, size: 0.1, gravity: 6 });
      this.ui.banner(`🎰 JACKPOT +${points}`, '#ffd25a', 1500);
    } else if (result === 'match' || result === 'rainbow') {
      ball.state = 'absorb';
      ball.t = 0;
      sfx.match(this.run.combo);
      this.player.pulse();
      this.particles.burst(at, hex, 18, { speed: 5, size: 0.09, gravity: 6 });
      if (this.run.combo > 0 && this.run.combo % 10 === 0) this.ui.banner(`${this.run.combo} in a row!`, '#ffe58a', 900);
    } else if (result === 'shielded') {
      ball.state = 'gone';
      ball.mesh.visible = false;
      this.player.setShield(false);
      sfx.shielded();
      this.ui.flash('#8ff3ff');
      this.particles.burst(at, 0x8ff3ff, 30, { speed: 7, size: 0.12, gravity: 8 });
      this.particles.burst(at, hex, 14, { speed: 6, size: 0.14, gravity: 12 });
      this.ui.banner('Shield saved you!', '#8ff3ff', 900);
    } else {
      ball.state = 'gone';
      ball.mesh.visible = false;
      sfx.miss();
      rumble();
      this.world.addShake(0.5);
      this.ui.flash('#ff1f3d');
      this.particles.burst(at, hex, 34, { speed: 9, size: 0.17, gravity: 14, life: 1 });
      if (boostBefore > 1 && !this.run.over) this.ui.banner('Back to normal speed', '#8ff3ff', 1000);
      if (this.run.over) {
        this.phase = 'dying';
        this.dyingT = 1.3;
        this.input.steering = false;
        sfx.gameOver();
        return false;
      }
    }
    return true;
  }

  private endRun(): void {
    this.phase = 'over';
    this.ui.showHud(false);
    const d = this.run.difficulty;
    const isBest = this.run.score > save.bestFor(d).score;
    if (isBest) save.setBest(d, this.run.score, this.run.rowsPassed);
    this.clearRows();
    this.resetPlayerLook();
    const rank = board.qualifies(d, this.run.score) ? board.rankFor(d, this.run.score) : null;
    this.reportRun('over', rank !== null);
    this.ui.showGameOver(this.run, isBest && this.run.score > 0, rank, save.initials, !board.enabled || board.top(d) !== null);
  }

  /** Sends the anonymous stats for the current run, once. Very short false starts aren't sent. */
  private reportRun(ended: 'over' | 'quit' | 'restart' | 'left', qualified = false, leaving = false): void {
    if (!this.runOpen) return;
    this.runOpen = false;
    const r = this.run;
    if (this.playSeconds < 1 && r.rowsPassed === 0) return;
    const st = this.runStats;
    telemetry.run(
      {
        difficulty: r.difficulty,
        controls: this.mode,
        score: r.score,
        rows: r.rowsPassed,
        bestCombo: r.bestCombo,
        seconds: Math.round(this.playSeconds * 10) / 10,
        ended,
        topSpeed: Math.round(st.topSpeed * 10) / 10,
        fps: st.frameTime > 1 ? Math.round(st.frames / st.frameTime) : null,
        pickups: st.pickups,
        jackpotHits: st.jackpotHits,
        jumps: st.jumps,
        qualified,
      },
      leaving,
    );
  }

  private animateRows(dt: number): void {
    const t = this.time;
    animateColorPads(t);
    for (const row of this.rows) {
      for (const b of row.balls) {
        if (!b || b.state === 'gone') continue;
        if (b.state === 'absorb') {
          b.t += dt * 7;
          const k = Math.max(0, 1 - b.t);
          b.mesh.scale.setScalar(k);
          const p = this.playerPos();
          b.mesh.position.lerp(p, Math.min(1, dt * 20));
          if (k <= 0) {
            b.state = 'gone';
            b.mesh.visible = false;
          }
          continue;
        }
        // Slide to its lane's spot (a Magnet can move it), with a little hop on the way.
        const spot = row.laneSpots[b.lane];
        const gap = b.base.distanceTo(spot);
        if (gap > 0.001) b.base.lerp(spot, 1 - Math.exp(-dt * 11));
        const bob = Math.sin(t * 3 + b.phase) * 0.06 + Math.min(0.9, gap * 0.4);
        b.mesh.position.copy(b.base).addScaledVector(b.up, bob);
        b.mesh.scale.setScalar(1);
        b.mesh.rotation.y = t * 0.8 + b.phase;
      }
      if (row.pickup && !row.pickup.taken) animatePickup(row.pickup.obj, t + row.d);
      if (row.pickup?.taken) {
        row.pickup.t += dt * 5;
        row.pickup.obj.scale.setScalar(Math.max(0, 1 - row.pickup.t));
      }
      if (row.pad?.passed) {
        // The arch bursts outward and vanishes so the camera (which trails the ball) never looks through it.
        const arch = row.pad.obj.getObjectByName('arch')!;
        if (arch.visible) {
          row.pad.t += dt * 6;
          arch.scale.setScalar(1 + row.pad.t * 0.5);
          if (row.pad.t >= 1) arch.visible = false;
        }
      }
    }
  }
}

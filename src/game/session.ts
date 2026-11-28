// The game: runs the main loop, spawns rows along the road, and ties rules, 3D and input together.

import * as THREE from 'three';
import { COLORS, CONFIG, laneOffset, type ColorId, type PowerKind } from '../config';
import { sfx } from '../audio/sfx';
import { rumble } from '../input/gamepad';
import { InputHub } from '../input/index';
import type { ControlMode, Intent } from '../input/types';
import { save } from '../save';
import { MODES, MODE_HINTS, Overlay, type ScreenId } from '../ui/overlay';
import { BallPool, PlayerBall, Particles, animateColorPads, animatePickup, makeColorPad, makePickup } from '../world/actors';
import { World } from '../world/scene';
import { RoadMeshes, TrackPath, newFrame, orientToFrame } from '../world/track';
import { NO_BALL, RowPlanner, colorCountForRow, type RowPlan } from './rows';
import { currentSpeed, levelOf, newRun, passColorPad, resolveRow, takePickupRow, tickRun, type RunState } from './rules';

type Phase = 'menu' | 'countdown' | 'playing' | 'paused' | 'dying' | 'over';

interface LiveBall {
  mesh: THREE.Mesh;
  color: ColorId;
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
  resolved: boolean;
  pad?: { obj: THREE.Group; d: number; passed: boolean; color: ColorId; t: number };
  pickup?: { obj: THREE.Group; lane: number; kind: PowerKind; taken: boolean; t: number };
}

const PICKUP_LABEL: Record<PowerKind, string> = {
  rainbow: '🌈 Rainbow!',
  shield: '🛡️ Shield!',
  slowmo: '⏳ Slow-mo!',
  heart: '❤️ +1 Heart',
};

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
  private time = 0;
  private last = performance.now();
  private level = 1;
  private colorCount = 3;
  private mode: ControlMode;
  private menuIndex = 0;
  private f = newFrame();
  private v = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.world = new World(canvas, this.path);
    this.road = new RoadMeshes(this.path);
    this.world.scene.add(this.road.group, this.player.group, this.pool.group, this.particles.mesh, this.things);

    this.ui = new Overlay({
      play: () => this.startRun(),
      selectMode: (m) => this.setMode(m, true),
      resume: () => this.resume(),
      restart: () => this.startRun(),
      quit: () => this.toMenu(),
      toggleMute: () => this.toggleMute(),
      pause: () => this.pause(),
      screenChanged: (id) => this.onScreen(id),
    });
    this.input = new InputHub((i) => this.onIntent(i), canvas);
    this.input.onGamepadChange = (on) => this.onGamepad(on);

    sfx.setMuted(save.muted);
    this.ui.setMuted(save.muted);
    this.ui.setBest(save.best, save.bestRows);
    this.mode = save.mode ?? this.recommendedMode();
    this.setMode(this.mode, false);
    this.updatePadStatus();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('blur', () => this.pause());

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
      else if (i.kind === 'pause' || i.kind === 'back') this.pause();
      return;
    }
    if (this.phase === 'paused') {
      if (i.kind === 'pause' || i.kind === 'confirm') this.resume();
      else if (i.kind === 'back') this.toMenu();
      else if (i.kind === 'step') this.setMode(MODES[(MODES.indexOf(this.mode) + i.dir + MODES.length) % MODES.length], true);
      return;
    }
    if (this.phase === 'over' && screen === 'over') {
      if (i.kind === 'confirm') this.startRun();
      else if (i.kind === 'back' || i.kind === 'pause') this.toMenu();
      return;
    }
    if (this.phase === 'menu') {
      if (screen === 'how' || screen === 'install') {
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
        if (!(focused instanceof HTMLButtonElement) || focused.id === 'playBtn') this.startRun();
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
    this.phase = 'menu';
    this.clearRows();
    this.ui.showHud(false);
    this.ui.countdown('');
    this.ui.hideHint();
    this.ui.setBest(save.best, save.bestRows);
    this.ui.show('menu');
    this.updatePadStatus();
    this.player.endRainbow();
    this.player.setShield(false);
  }

  // ------------------------------------------------------------------------------------------
  // Runs

  private startRun(): void {
    sfx.unlock();
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.clearRows();
    const startColor = Math.floor(Math.random() * colorCountForRow(0));
    this.planner = new RowPlanner(Math.floor(Math.random() * 1e9), startColor);
    this.run = newRun(startColor);
    this.path.difficultyFrom = this.playerD;
    this.nextRowD = this.playerD + CONFIG.firstRowAt;
    this.level = 1;
    this.colorCount = colorCountForRow(0);
    this.player.endRainbow();
    this.player.setColor(startColor);
    this.player.setShield(false);
    this.phase = 'countdown';
    this.countdownT = 3;
    this.countdownShown = '';
    this.ui.resetHud();
    this.ui.updateHud(this.run, false);
    this.ui.show(null);
    this.ui.showHud(true);
    this.input.resetSteering();
    this.ui.hint(MODE_HINTS[this.mode], 4000);
    if (this.mode === 'touch') this.ui.introArrows();
    this.spawnRows();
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
      const row: LiveRow = { plan, d, balls: [], resolved: false };
      const f = this.path.frameAt(d, this.f);
      for (let l = 0; l < CONFIG.lanes; l++) {
        const color = plan.balls[l];
        if (color === NO_BALL) {
          row.balls.push(null);
          continue;
        }
        const mesh = this.pool.get(color);
        const base = f.pos.clone().addScaledVector(f.right, laneOffset(l)).addScaledVector(f.up, CONFIG.ballRadius);
        mesh.position.copy(base);
        row.balls.push({ mesh, color, base, up: f.up.clone(), phase: Math.random() * 6, state: 'idle', t: 0 });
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
        const p = makePickup(plan.pickup.kind);
        p.position.copy(f.pos).addScaledVector(f.right, laneOffset(plan.pickup.lane));
        orientToFrame(p, f);
        this.things.add(p);
        row.pickup = { obj: p, lane: plan.pickup.lane, kind: plan.pickup.kind, taken: false, t: 0 };
      }
      this.rows.push(row);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Main loop

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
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
      const target = currentSpeed(this.run);
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * 2.5));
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
    }

    // Slide between lanes and lean into the move.
    const target = laneOffset(this.lane);
    const before = this.lateral;
    if (moving) this.lateral += (target - this.lateral) * (1 - Math.exp(-dt * 18));
    const vel = dt > 0 ? (this.lateral - before) / dt : 0;
    this.lean += (THREE.MathUtils.clamp(vel * 0.03, -0.35, 0.35) - this.lean) * (1 - Math.exp(-dt * 12));

    this.player.update(this.path, this.playerD, this.lateral, this.lean, this.rolled, moving ? dt : 0);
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
    if (row.pickup && this.lane === row.pickup.lane) this.takePickup(row);
    else if (!this.hitBall(row.balls[this.lane]!)) return;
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
    const bonus = takePickupRow(this.run, p.kind);
    sfx.pickup();
    this.player.pulse();
    this.ui.banner(bonus ? `❤️ +${bonus} points` : PICKUP_LABEL[p.kind], '#fff', 1000);
    this.particles.burst(this.playerPos(1), p.kind === 'heart' ? 0xff5a8a : p.kind === 'shield' ? 0x8ff3ff : 0xffffff, 34, { speed: 6, size: 0.1, gravity: 3 });
    if (p.kind === 'rainbow') this.player.rainbow = true;
    if (p.kind === 'shield') this.player.setShield(true);
  }

  /** Rolled over a ball. Returns false if that ended the run. */
  private hitBall(ball: LiveBall): boolean {
    const { result } = resolveRow(this.run, ball.color);
    const at = ball.mesh.position;
    const hex = COLORS[ball.color].hex;
    if (result === 'match' || result === 'rainbow') {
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
    const isBest = this.run.score > save.best;
    if (isBest) {
      save.best = this.run.score;
      save.bestRows = this.run.rowsPassed;
      save.write();
    }
    this.clearRows();
    this.player.endRainbow();
    this.player.setShield(false);
    this.ui.showGameOver(this.run, isBest && this.run.score > 0);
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
        const bob = Math.sin(t * 3 + b.phase) * 0.06;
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
